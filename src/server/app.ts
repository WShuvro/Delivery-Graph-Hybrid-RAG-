import { Hono } from 'hono'
import { z } from 'zod'
import type { KnowledgeBase } from '../engine/knowledge-base.js'
import { verifyGrounding } from '../engine/ground.js'
import { RESEARCH_QUESTIONS } from '../engine/questions.js'
import type { AnswerResponse, CitationView, RetrievalResult } from '../engine/types.js'
import { rankByVector } from '../engine/vector.js'
import type { Store } from '../db/store.js'
import { runRecordAgent } from './agent.js'
import { embedTexts, embeddingModel, modelConfigured, modelProvider, synthesize } from './llm.js'

const retrieveSchema = z.object({
  question: z.string().trim().min(3).max(500),
  projectId: z.string().trim().min(1).nullable().optional(),
})

const answerSchema = z.object({
  retrievalId: z.string().trim().min(4),
  prefer: z.enum(['model', 'extractive']).optional(),
})

const ingestSchema = z.object({
  title: z.string().trim().min(3).max(160),
  projectId: z.string().trim().min(1).nullable().optional(),
  kind: z.enum(['note', 'meeting', 'adr', 'incident', 'lesson', 'runbook']),
  body: z.string().trim().min(40).max(20000),
  authoredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  createRecord: z.enum(['decision', 'risk']).nullable().optional(),
})

export interface AppState {
  kb: KnowledgeBase
  store: Store
  vectors: Map<string, Float32Array>
  embeddingError: string | null
}

export function createApp(state: AppState) {
  const app = new Hono()

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      model: modelConfigured(),
      provider: modelProvider(),
      agent: 'record',
      embeddings: state.vectors.size > 0,
      embeddingError: state.embeddingError,
    }),
  )

  app.get('/api/stats', (c) => c.json(state.kb.stats()))

  app.get('/api/graph', (c) => {
    const nodes = state.kb.listNodes().map((node) => ({
      id: node.id,
      type: node.type,
      title: node.title,
      projectId: node.projectId,
    }))
    const edges = state.kb
      .listEdges()
      .filter((edge) => nodes.some((node) => node.id === edge.sourceId) && nodes.some((node) => node.id === edge.targetId))
      .map((edge) => ({ id: edge.id, source: edge.sourceId, target: edge.targetId, type: edge.type }))
    return c.json({ nodes, edges })
  })

  app.get('/api/nodes/:id', (c) => {
    const dossier = state.kb.dossier(c.req.param('id'))
    if (!dossier) return c.json({ error: 'Record not found.' }, 404)
    return c.json(dossier)
  })

  app.get('/api/records', (c) => c.json({ records: state.kb.records(c.req.query('type') || undefined) }))

  app.get('/api/questions', (c) =>
    c.json({
      questions: RESEARCH_QUESTIONS.map((question) => ({
        id: question.id,
        question: question.question,
        expectRefusal: question.expectRefusal,
      })),
    }),
  )

  app.post('/api/retrieve', async (c) => {
    const parsed = retrieveSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'Enter a question of at least 3 characters.' }, 400)
    const dense = await denseHits(state, parsed.data.question)
    const retrieval = state.kb.retrieve(parsed.data.question, {
      projectBias: parsed.data.projectId ?? null,
      dense,
    })
    state.store.saveRetrieval(retrieval)
    return c.json(retrieval)
  })

  app.post('/api/answer', async (c) => {
    const parsed = answerSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'Missing retrieval. Search the record first.' }, 400)
    const retrieval = state.store.getRetrieval(parsed.data.retrievalId)
    if (!retrieval) return c.json({ error: 'That search expired. Run it again.' }, 404)
    const response = await answerFrom(state.kb, retrieval, parsed.data.prefer)
    return c.json(response)
  })

  app.post('/api/agent', async (c) => {
    const parsed = retrieveSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'Enter a question of at least 3 characters.' }, 400)
    const projectId = parsed.data.projectId ?? null
    const run = await runRecordAgent({
      question: parsed.data.question,
      projectId,
      kb: state.kb,
      denseFor: (question) => denseHits(state, question),
      write: modelConfigured() ? synthesize : null,
    })
    state.store.saveRetrieval(run.retrieval)
    return c.json(run)
  })

  app.post('/api/documents', async (c) => {
    const parsed = ingestSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'Title, date, kind, and a note of at least 40 characters are required.' }, 400)
    if (parsed.data.projectId && !state.kb.getNode(parsed.data.projectId)) {
      return c.json({ error: 'Unknown project.' }, 400)
    }
    const result = state.kb.ingest({
      title: parsed.data.title,
      projectId: parsed.data.projectId ?? null,
      kind: parsed.data.kind,
      body: parsed.data.body,
      authoredAt: parsed.data.authoredAt,
      createRecord: parsed.data.createRecord ?? null,
    })
    state.store.saveCorpus(state.kb.snapshot())
    state.vectors = new Map()
    state.embeddingError = embeddingModel() ? 'Embeddings were cleared after ingest. Restart to rebuild them.' : null
    const linked = result.linkedNodeIds
      .map((id) => state.kb.getNode(id))
      .filter((node) => node != null)
      .map((node) => ({ id: node.id, title: node.title, type: node.type }))
    return c.json({ ...result, linked })
  })

  app.post('/api/evaluate', (c) => {
    const rows = state.kb.grade(RESEARCH_QUESTIONS)
    const passed = rows.filter((row) => row.pass).length
    return c.json({
      passed,
      total: rows.length,
      rows,
    })
  })

  return app
}

async function denseHits(state: AppState, question: string) {
  const model = embeddingModel()
  if (!model || state.vectors.size === 0) return null
  try {
    const [vector] = await embedTexts([question], model)
    if (!vector) return null
    return rankByVector(Float32Array.from(vector), state.vectors, 40)
  } catch (error) {
    state.embeddingError = error instanceof Error ? error.message : 'Embedding query failed.'
    return null
  }
}

async function answerFrom(
  kb: KnowledgeBase,
  retrieval: RetrievalResult,
  prefer: 'model' | 'extractive' | undefined,
): Promise<AnswerResponse> {
  const draft = kb.compose(retrieval)
  const citationsFor = (ids: string[]): CitationView[] =>
    ids.map((chunkId) => {
      const passage = retrieval.passages.find((item) => item.chunkId === chunkId)
      const node = passage?.nodeId ? kb.getNode(passage.nodeId) : undefined
      const projectId = passage?.projectId ?? null
      const project = projectId ? kb.getNode(projectId) : undefined
      return {
        chunkId,
        label: passage?.documentTitle ?? node?.title ?? chunkId,
        kind: passage?.kind ?? 'record',
        projectTitle: project?.title ?? null,
        text: passage?.text ?? node?.summary ?? '',
        nodeId: passage?.nodeId ?? null,
        documentId: passage?.documentId ?? null,
      }
    })

  if (draft.mode === 'refusal' || prefer === 'extractive' || !modelConfigured()) {
    return {
      retrievalId: retrieval.id,
      mode: draft.mode === 'extractive' ? 'extractive' : draft.mode,
      text: draft.text,
      grounded: draft.grounded,
      citations: citationsFor(draft.citationIds),
      droppedSentences: 0,
      warning: null,
    }
  }

  try {
    const raw = await synthesize(retrieval.question, retrieval.passages)
    const allowed = new Set(retrieval.passages.map((passage) => passage.chunkId))
    const checked = verifyGrounding(raw, allowed)
    if (checked.citationIds.length === 0) {
      return {
        retrievalId: retrieval.id,
        mode: draft.mode === 'briefing' ? 'briefing' : 'extractive',
        text: draft.text,
        grounded: draft.grounded,
        citations: citationsFor(draft.citationIds),
        droppedSentences: checked.droppedSentences,
        warning: 'The model answer had no valid citations, so the extractive answer was kept.',
      }
    }
    return {
      retrievalId: retrieval.id,
      mode: 'model',
      text: checked.text,
      grounded: true,
      citations: citationsFor(checked.citationIds),
      droppedSentences: checked.droppedSentences,
      warning: checked.droppedSentences > 0 ? 'Sentences without a real citation were removed.' : null,
    }
  } catch (error) {
    return {
      retrievalId: retrieval.id,
      mode: draft.mode === 'briefing' ? 'briefing' : 'extractive',
      text: draft.text,
      grounded: draft.grounded,
      citations: citationsFor(draft.citationIds),
      droppedSentences: 0,
      warning: error instanceof Error ? error.message : 'Model unavailable. Answered from the passages directly.',
    }
  }
}

export async function loadEmbeddings(state: AppState) {
  const model = embeddingModel()
  if (!model) return
  const cached = state.store.loadEmbeddings(model)
  const missing = state.kb
    .snapshot()
    .chunks.filter((chunk) => !cached.has(chunk.id))
  try {
    for (let offset = 0; offset < missing.length; offset += 64) {
      const batch = missing.slice(offset, offset + 64)
      const vectors = await embedTexts(
        batch.map((chunk) => chunk.text),
        model,
      )
      batch.forEach((chunk, index) => {
        const vector = vectors[index]
        if (vector) cached.set(chunk.id, Float32Array.from(vector))
      })
    }
    state.store.saveEmbeddings(model, cached)
    state.vectors = cached
  } catch (error) {
    state.embeddingError = error instanceof Error ? error.message : 'Could not build embeddings.'
    state.vectors = cached
  }
}
