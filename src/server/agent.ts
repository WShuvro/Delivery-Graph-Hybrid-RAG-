import type { KnowledgeBase } from '../engine/knowledge-base.js'
import { verifyGrounding } from '../engine/ground.js'
import type { AnswerResponse, CitationView, RankedPassage, RetrievalResult } from '../engine/types.js'

export interface AgentStep {
  name: 'search_map' | 'write_answer'
  summary: string
}

export interface AgentRun {
  agent: 'record'
  ran: boolean
  reason: string | null
  steps: AgentStep[]
  retrieval: RetrievalResult
  answer: AnswerResponse
}

/**
 * The record agent follows the Hybrid RAG instruction:
 * it is connected to the knowledge map, it searches, then it answers.
 * A model may write the second step. It cannot skip the first.
 */
export async function runRecordAgent(input: {
  question: string
  projectId: string | null
  kb: KnowledgeBase
  denseFor: (question: string) => Promise<Array<{ id: string; score: number }> | null>
  write: ((question: string, passages: RankedPassage[]) => Promise<string>) | null
}): Promise<AgentRun> {
  const dense = await input.denseFor(input.question)
  const retrieval = input.kb.retrieve(input.question, {
    projectBias: input.projectId,
    dense,
  })
  const replaced = retrieval.expanded.some((node) => node.path.some((step) => step.type === 'SUPERSEDES'))
  const steps: AgentStep[] = [
    {
      name: 'search_map',
      summary: replaced
        ? 'Searched the knowledge map. A replaced decision is linked, so the newer record is included.'
        : 'Searched the knowledge map.',
    },
  ]

  if (retrieval.mode === 'refusal') {
    const draft = input.kb.compose(retrieval)
    steps.push({
      name: 'write_answer',
      summary: 'The map does not contain the leftover words, so the agent refused.',
    })
    return pack(input.kb, retrieval, steps, draft.text, 'refusal', draft.citationIds, draft.grounded, 0, null, true, null)
  }

  if (!input.write) {
    const draft = input.kb.compose(retrieval)
    steps.push({
      name: 'write_answer',
      summary: 'No model key is set, so the answer was copied from the notes the search found.',
    })
    return pack(
      input.kb,
      retrieval,
      steps,
      draft.text,
      draft.mode === 'briefing' ? 'briefing' : 'extractive',
      draft.citationIds,
      draft.grounded,
      0,
      null,
      false,
      'Add a Gemini key to let the agent write this answer. The search still ran.',
    )
  }

  try {
    const raw = await input.write(retrieval.question, retrieval.passages)
    const allowed = new Set(retrieval.passages.map((passage) => passage.chunkId))
    const checked = verifyGrounding(raw, allowed)
    if (checked.citationIds.length === 0) {
      const draft = input.kb.compose(retrieval)
      steps.push({
        name: 'write_answer',
        summary: 'The model answer had no real citation, so the copied sentences were kept.',
      })
      return pack(
        input.kb,
        retrieval,
        steps,
        draft.text,
        draft.mode === 'briefing' ? 'briefing' : 'extractive',
        draft.citationIds,
        draft.grounded,
        checked.droppedSentences,
        'The model answer had no valid citations, so the extractive answer was kept.',
        true,
        null,
      )
    }
    steps.push({
      name: 'write_answer',
      summary: 'Wrote the answer from the passages the search returned.',
    })
    return pack(
      input.kb,
      retrieval,
      steps,
      checked.text,
      'model',
      checked.citationIds,
      true,
      checked.droppedSentences,
      checked.droppedSentences > 0 ? 'Sentences without a real citation were removed.' : null,
      true,
      null,
    )
  } catch (error) {
    const draft = input.kb.compose(retrieval)
    steps.push({
      name: 'write_answer',
      summary: 'The model could not be reached, so the answer was copied from the notes.',
    })
    return pack(
      input.kb,
      retrieval,
      steps,
      draft.text,
      draft.mode === 'briefing' ? 'briefing' : 'extractive',
      draft.citationIds,
      draft.grounded,
      0,
      null,
      false,
      error instanceof Error ? error.message : 'The agent could not reach the model.',
    )
  }
}

function pack(
  kb: KnowledgeBase,
  retrieval: RetrievalResult,
  steps: AgentStep[],
  text: string,
  mode: AnswerResponse['mode'],
  citationIds: string[],
  grounded: boolean,
  droppedSentences: number,
  warning: string | null,
  ran: boolean,
  reason: string | null,
): AgentRun {
  const citations: CitationView[] = citationIds.map((chunkId) => {
    const passage = retrieval.passages.find((item) => item.chunkId === chunkId)
    const node = passage?.nodeId ? kb.getNode(passage.nodeId) : undefined
    const project = passage?.projectId ? kb.getNode(passage.projectId) : undefined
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
  return {
    agent: 'record',
    ran,
    reason,
    steps,
    retrieval,
    answer: {
      retrievalId: retrieval.id,
      mode,
      text,
      grounded,
      citations,
      droppedSentences,
      warning,
    },
  }
}
