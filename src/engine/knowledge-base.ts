import { Bm25Index } from './bm25.js'
import { chunkText } from './chunk.js'
import { FUSION_K, reciprocalRankFusion } from './rrf.js'
import { normalizePhrase, sentencesOf, tokenize } from './tokenize.js'
import type {
  AnswerDraft,
  ChunkRecord,
  Corpus,
  DocumentRecord,
  EdgeType,
  EvalRow,
  ExpandedNode,
  GraphEdge,
  GraphNode,
  LinkedEntity,
  RankedPassage,
  ResearchQuestion,
  RetrievalResult,
} from './types.js'

const HOP_DECAY = 0.78
const MAX_HOPS = 2
const LIST_SIZE = 40
const PASSAGE_LIMIT = 8

const TRAVERSAL = new Set<EdgeType>([
  'SUPERSEDES',
  'MITIGATES',
  'RAISES',
  'LEARNED_FROM',
  'DEPENDS_ON',
  'REJECTS',
  'USES',
  'OWNED_BY',
  'PART_OF',
])

export interface RetrieveOptions {
  projectBias?: string | null
  dense?: Array<{ id: string; score: number }> | null
  id?: string
  now?: string
}

export interface IngestInput {
  title: string
  projectId: string | null
  kind: string
  body: string
  authoredAt: string
  createRecord?: 'decision' | 'risk' | null
}

export interface IngestResult {
  documentId: string
  nodeId: string | null
  linkedNodeIds: string[]
  chunkCount: number
}

interface Adjacency {
  otherId: string
  type: EdgeType
  weight: number
  fromId: string
  toId: string
}

interface AliasEntry {
  nodeId: string
  alias: string
  phrase: string
  score: number
}

export class KnowledgeBase {
  private nodes: GraphNode[]
  private edges: GraphEdge[]
  private documents: DocumentRecord[]
  private chunks: ChunkRecord[]
  private readonly version: number
  private nodeById = new Map<string, GraphNode>()
  private docById = new Map<string, DocumentRecord>()
  private chunkById = new Map<string, ChunkRecord>()
  private adjacency = new Map<string, Adjacency[]>()
  private aliases: AliasEntry[] = []
  private bm25!: Bm25Index

  constructor(corpus: Corpus) {
    this.version = corpus.version
    this.nodes = corpus.nodes.map((node) => ({ ...node, aliases: [...node.aliases], properties: { ...node.properties } }))
    this.edges = corpus.edges.map((edge) => ({ ...edge }))
    this.documents = corpus.documents.map((doc) => ({ ...doc }))
    this.chunks = corpus.chunks.map((chunk) => ({ ...chunk }))
    this.reindex()
  }

  snapshot(): Corpus {
    return {
      version: this.version,
      nodes: this.nodes.map((node) => ({ ...node, aliases: [...node.aliases], properties: { ...node.properties } })),
      edges: this.edges.map((edge) => ({ ...edge })),
      documents: this.documents.map((doc) => ({ ...doc })),
      chunks: this.chunks.map((chunk) => ({ ...chunk })),
    }
  }

  stats() {
    const projects = this.nodes
      .filter((node) => node.type === 'project')
      .map((node) => ({ id: node.id, title: node.title }))
    return {
      nodes: this.nodes.length,
      edges: this.edges.length,
      documents: this.documents.length,
      chunks: this.chunks.length,
      projects,
    }
  }

  listNodes(): GraphNode[] {
    return this.nodes
  }

  listEdges(): GraphEdge[] {
    return this.edges
  }

  getNode(id: string): GraphNode | undefined {
    return this.nodeById.get(id)
  }

  dossier(id: string) {
    const node = this.nodeById.get(id)
    if (!node) return null
    const relations = this.edges
      .filter((edge) => edge.sourceId === id || edge.targetId === id)
      .map((edge) => {
        const outbound = edge.sourceId === id
        const otherId = outbound ? edge.targetId : edge.sourceId
        const other = this.nodeById.get(otherId)
        const doc = this.docById.get(otherId)
        return {
          edgeId: edge.id,
          type: edge.type,
          direction: outbound ? 'out' : 'in',
          otherId,
          otherTitle: other?.title ?? doc?.title ?? otherId,
          otherType: other?.type ?? (doc ? 'document' : 'record'),
        }
      })
    const sources = this.chunks
      .filter((chunk) => Boolean(chunk.documentId) && this.documentEvidences(chunk.documentId ?? '', id))
      .filter((chunk) => chunk.text.trim() !== node.summary.trim())
      .slice(0, 4)
      .map((chunk) => ({
        chunkId: chunk.id,
        text: chunk.text,
        title: this.passageTitle(chunk),
      }))
    return { node, relations, sources }
  }

  records(type?: string) {
    return this.nodes
      .filter((node) => !type || node.type === type)
      .map((node) => {
        const owner = node.properties.ownerId ? this.nodeById.get(node.properties.ownerId) : undefined
        const project = node.projectId ? this.nodeById.get(node.projectId) : undefined
        return {
          id: node.id,
          type: node.type,
          title: node.title,
          summary: node.summary,
          projectId: node.projectId,
          project: project?.title ?? null,
          status: node.properties.status ?? null,
          date: node.properties.date ?? null,
          owner: owner?.title ?? null,
          severity: node.properties.severity ?? null,
          adr: node.properties.adr ?? null,
          role: node.properties.role ?? null,
        }
      })
  }

  retrieve(question: string, options: RetrieveOptions = {}): RetrievalResult {
    const entities = this.mergeSeeds(this.linkEntities(question), this.lexicalNodes(question))
    const expanded = this.expand(entities)
    const graphScores = this.graphChunkScores(expanded)
    const bm25Hits = this.bm25.search(question, LIST_SIZE)
    const graphHits = [...graphScores.entries()]
      .filter(([, score]) => score >= 0.2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, LIST_SIZE)
    const denseHits = options.dense ?? []
    const channels: RetrievalResult['channels'] = ['bm25', 'graph']
    const lists = [bm25Hits.map((hit) => hit.id), graphHits.map(([id]) => id)]
    if (denseHits.length > 0) {
      channels.push('dense')
      lists.push(denseHits.slice(0, LIST_SIZE).map((hit) => hit.id))
    }
    const fused = reciprocalRankFusion(lists, FUSION_K)
    const bm25Rank = rankMap(bm25Hits.map((hit) => hit.id))
    const graphRank = rankMap(graphHits.map(([id]) => id))
    const denseRank = rankMap(denseHits.map((hit) => hit.id))
    const bm25Score = new Map(bm25Hits.map((hit) => [hit.id, hit.score]))
    const denseScore = new Map(denseHits.map((hit) => [hit.id, hit.score]))

    let ranked = [...fused.entries()].map(([chunkId, score]) => {
      const chunk = this.chunkById.get(chunkId)
      const projectId = this.projectOfChunk(chunk)
      let fusedScore = score
      if (options.projectBias && projectId) {
        fusedScore *= projectId === options.projectBias ? 1.28 : 0.62
      }
      return { chunkId, fusedScore, projectId }
    })
    ranked.sort((a, b) => b.fusedScore - a.fusedScore || a.chunkId.localeCompare(b.chunkId))
    const topLexical = bm25Hits[0]?.id
    if (topLexical && !ranked.slice(0, PASSAGE_LIMIT).some((item) => item.chunkId === topLexical)) {
      const pinned = ranked.find((item) => item.chunkId === topLexical)
      const chunk = this.chunkById.get(topLexical)
      ranked = [
        pinned ?? {
          chunkId: topLexical,
          fusedScore: fused.get(topLexical) ?? 0,
          projectId: this.projectOfChunk(chunk),
        },
        ...ranked.filter((item) => item.chunkId !== topLexical),
      ]
    }
    ranked = diversify(
      ranked,
      (item) => {
        const chunk = this.chunkById.get(item.chunkId)
        if (chunk?.nodeId && !chunk.documentId) return '__summary__'
        return chunk?.documentId ?? item.chunkId
      },
      2,
    )

    const passages: RankedPassage[] = []
    for (const item of ranked.slice(0, PASSAGE_LIMIT)) {
      const chunk = this.chunkById.get(item.chunkId)
      if (!chunk) continue
      passages.push({
        chunkId: chunk.id,
        documentId: chunk.documentId,
        nodeId: chunk.nodeId,
        documentTitle: this.passageTitle(chunk),
        projectId: item.projectId,
        kind: this.passageKind(chunk),
        text: chunk.text,
        bm25: round(bm25Score.get(chunk.id) ?? this.bm25.score(question, chunk.id)),
        graph: round(graphScores.get(chunk.id) ?? 0),
        dense: round(denseScore.get(chunk.id) ?? 0),
        fused: round(item.fusedScore),
        ranks: {
          bm25: bm25Rank.get(chunk.id),
          graph: graphRank.get(chunk.id),
          dense: denseRank.get(chunk.id),
        },
      })
    }

    const judgement = this.judge(question, entities, passages)
    return {
      id: options.id ?? createId('ret'),
      question,
      createdAt: options.now ?? new Date().toISOString(),
      entities,
      expanded: expanded.slice(0, 18),
      passages,
      mode: judgement.mode,
      refusal: judgement.refusal,
      channels,
      projectBias: options.projectBias ?? null,
    }
  }

  compose(retrieval: RetrievalResult): AnswerDraft {
    if (retrieval.mode === 'refusal') {
      return {
        mode: 'refusal',
        text: retrieval.refusal ?? 'The delivery record does not contain that.',
        citationIds: [],
        grounded: false,
      }
    }
    if (retrieval.mode === 'briefing') {
      return this.composeBriefing(retrieval)
    }
    return this.composeExtractive(retrieval)
  }

  ingest(input: IngestInput): IngestResult {
    const documentId = createId('doc')
    const document: DocumentRecord = {
      id: documentId,
      projectId: input.projectId,
      title: input.title.trim(),
      kind: input.kind,
      body: input.body.trim(),
      authoredAt: input.authoredAt,
      origin: 'user',
    }
    this.documents.push(document)
    const parts = chunkText(document.body)
    parts.forEach((text, ordinal) => {
      this.chunks.push({
        id: `${documentId}__${ordinal}`,
        documentId,
        nodeId: null,
        ordinal,
        text,
      })
    })
    let nodeId: string | null = null
    if (input.createRecord === 'decision' || input.createRecord === 'risk') {
      nodeId = createId(input.createRecord === 'decision' ? 'd' : 'r')
      const summary = sentencesOf(input.body)[0] ?? input.body.slice(0, 280)
      const node: GraphNode = {
        id: nodeId,
        type: input.createRecord,
        title: input.title.trim(),
        summary,
        aliases: [input.title.trim()],
        projectId: input.projectId,
        properties: {
          status: input.createRecord === 'decision' ? 'accepted' : 'open',
          date: input.authoredAt,
          origin: 'user',
        },
      }
      this.nodes.push(node)
      this.chunks.push({
        id: `sum_${nodeId}`,
        documentId: null,
        nodeId,
        ordinal: 0,
        text: summary,
      })
      if (input.projectId) this.edges.push(makeEdge('PART_OF', nodeId, input.projectId))
      this.edges.push(makeEdge('EVIDENCED_BY', nodeId, documentId))
    }
    const linked = this.mentionEdgesFor(document)
    this.reindex()
    return { documentId, nodeId, linkedNodeIds: linked, chunkCount: parts.length }
  }

  grade(questions: ResearchQuestion[]): EvalRow[] {
    return questions.map((question) => {
      const started = Date.now()
      const retrieval = this.retrieve(question.question)
      const ms = Date.now() - started
      const topDocs = unique(
        retrieval.passages.map((passage) => passage.documentId).filter((id): id is string => Boolean(id)),
      )
      const expandedIds = new Set([
        ...retrieval.entities.map((entity) => entity.nodeId),
        ...retrieval.expanded.map((node) => node.nodeId),
      ])
      const hitDocuments = question.expectDocuments.filter((id) => topDocs.includes(id))
      const hitNodes = question.expectNodes.filter((id) => expandedIds.has(id))
      const refused = retrieval.mode === 'refusal'
      const docsOk = question.expectDocuments.length === 0 || hitDocuments.length > 0
      const nodesOk = question.expectNodes.length === 0 || hitNodes.length > 0
      const pass = question.expectRefusal ? refused : !refused && docsOk && nodesOk
      const missingNodes = question.expectNodes.filter((id) => !hitNodes.includes(id))
      const detail = question.expectRefusal
        ? refused
          ? 'Refused without guessing.'
          : 'Expected a refusal, but an answer was composed.'
        : !docsOk
          ? `Expected ${question.expectDocuments.join(', ')} in the context pack.`
          : !nodesOk
            ? `Missing graph nodes ${missingNodes.join(', ')}.`
            : `Retrieved ${hitDocuments.join(', ')}.`
      return {
        id: question.id,
        question: question.question,
        expectRefusal: question.expectRefusal,
        refused,
        hitDocuments,
        hitNodes,
        topTitles: retrieval.passages.slice(0, 3).map((passage) => passage.documentTitle),
        pass,
        detail,
        ms,
      }
    })
  }

  private composeExtractive(retrieval: RetrievalResult): AnswerDraft {
    const queryTokens = new Set(tokenize(retrieval.question))
    const covered = new Set<string>()
    const chosen: Array<{ text: string; chunkId: string; score: number }> = []
    const pieces = retrieval.passages.flatMap((passage) => {
      const parts = sentencesOf(passage.text)
      const usable = parts.length > 0 ? parts : [passage.text.trim()]
      return usable.map((sentence) => {
        const tokens = tokenize(sentence)
        const overlap = tokens.filter((token) => queryTokens.has(token)).length
        return {
          sentence,
          chunkId: passage.chunkId,
          score: overlap * 2 + passage.fused * 10 + (passage.nodeId ? 0.15 : 0),
        }
      })
    })
    pieces.sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId))
    for (const piece of pieces) {
      if (chosen.length >= 4) break
      const tokens = tokenize(piece.sentence)
      const novel = tokens.filter((token) => queryTokens.has(token) && !covered.has(token))
      const duplicate = chosen.some((item) => jaccard(tokenize(item.text), tokens) > 0.62)
      if (duplicate) continue
      if (chosen.length > 0 && novel.length === 0 && piece.score < 1.2) continue
      chosen.push({ text: piece.sentence, chunkId: piece.chunkId, score: piece.score })
      for (const token of tokens) {
        if (queryTokens.has(token)) covered.add(token)
      }
    }
    if (chosen.length === 0 && retrieval.passages[0]) {
      const fallback = sentencesOf(retrieval.passages[0].text)[0] ?? retrieval.passages[0].text
      chosen.push({ text: fallback, chunkId: retrieval.passages[0].chunkId, score: 0 })
    }
    const text = chosen
      .map((item) => `${ensurePeriod(item.text)} [${item.chunkId}]`)
      .join(' ')
    const citationIds = unique(chosen.map((item) => item.chunkId))
    return { mode: 'extractive', text, citationIds, grounded: citationIds.length > 0 }
  }

  private composeBriefing(retrieval: RetrievalResult): AnswerDraft {
    const preferred = retrieval.expanded
      .filter((node) => node.type === 'project' || node.type === 'product' || node.type === 'decision' || node.type === 'risk' || node.type === 'lesson')
      .slice(0, 4)
    const lines: string[] = []
    const citationIds: string[] = []
    for (const node of preferred) {
      const chunkId = `sum_${node.nodeId}`
      const chunk = this.chunkById.get(chunkId)
      if (!chunk) continue
      lines.push(`${ensurePeriod(chunk.text)} [${chunkId}]`)
      citationIds.push(chunkId)
    }
    if (lines.length === 0) return this.composeExtractive(retrieval)
    return { mode: 'briefing', text: lines.join(' '), citationIds, grounded: true }
  }

  private judge(
    question: string,
    entities: LinkedEntity[],
    passages: RankedPassage[],
  ): { mode: RetrievalResult['mode']; refusal: string | null } {
    const residual = residualTokens(question, entities)
    const top = passages.slice(0, 3)
    const topText = top.map((passage) => passage.text).join(' ')
    const topTokens = new Set(tokenize(topText))
    const covered = residual.filter((token) => tokenHits(token, topTokens))
    const coverage = residual.length === 0 ? 1 : covered.length / residual.length
    const strongEntity = entities.some((entity) => entity.score >= 0.8)
    const topBm25 = Math.max(0, ...passages.map((passage) => passage.bm25))

    if (residual.length === 0 && strongEntity) {
      return { mode: 'briefing', refusal: null }
    }
    if (residual.length > 0 && coverage < 0.34 && !(strongEntity && coverage >= 0.2 && topBm25 >= 3)) {
      const names = entities.slice(0, 3).map((entity) => entity.title)
      const refusal = names.length
        ? `The delivery record does not contain that. It links ${names.join(', ')}, and those records were not used to guess an answer.`
        : 'The delivery record does not contain that. No project, decision, risk, or lesson matched the question, so nothing was generated.'
      return { mode: 'refusal', refusal }
    }
    if (!strongEntity && coverage < 0.4 && topBm25 < 1.5) {
      return {
        mode: 'refusal',
        refusal:
          'The delivery record does not contain that. No project, decision, risk, or lesson matched the question, so nothing was generated.',
      }
    }
    return { mode: 'answer', refusal: null }
  }

  private lexicalNodes(question: string): LinkedEntity[] {
    const hits = this.bm25.search(question, 8)
    const found = new Map<string, number>()
    hits.forEach((hit, index) => {
      const chunk = this.chunkById.get(hit.id)
      if (!chunk || hit.score < 1) return
      const score = 0.5 + (8 - index) * 0.02
      const attach = (nodeId: string) => found.set(nodeId, Math.max(found.get(nodeId) ?? 0, score))
      if (chunk.nodeId) attach(chunk.nodeId)
      if (!chunk.documentId) return
      for (const edge of this.edges) {
        if (edge.type === 'EVIDENCED_BY' && edge.targetId === chunk.documentId) attach(edge.sourceId)
      }
    })
    return [...found.entries()].flatMap(([nodeId, score]) => {
      const node = this.nodeById.get(nodeId)
      if (!node) return []
      return [{ nodeId, title: node.title, type: node.type, score, matched: 'retrieved passage' }]
    })
  }

  private mergeSeeds(linked: LinkedEntity[], lexical: LinkedEntity[]): LinkedEntity[] {
    const byId = new Map<string, LinkedEntity>()
    for (const entity of [...linked, ...lexical]) {
      const current = byId.get(entity.nodeId)
      if (!current || entity.score > current.score) byId.set(entity.nodeId, entity)
    }
    return [...byId.values()].sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, 10)
  }

  private linkEntities(question: string): LinkedEntity[] {
    let working = ` ${normalizePhrase(question)} `
    const found = new Map<string, { score: number; matched: string }>()
    for (const entry of this.aliases) {
      const needle = ` ${entry.phrase} `
      if (!working.includes(needle)) continue
      working = working.replace(needle, ' ')
      const current = found.get(entry.nodeId)
      if (!current || entry.score > current.score) {
        found.set(entry.nodeId, { score: entry.score, matched: entry.alias })
      }
    }
    return [...found.entries()]
      .map(([nodeId, match]) => {
        const node = this.nodeById.get(nodeId)
        if (!node) return null
        return {
          nodeId,
          title: node.title,
          type: node.type,
          score: match.score,
          matched: match.matched,
        }
      })
      .filter((entity): entity is LinkedEntity => Boolean(entity))
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
      .slice(0, 8)
  }

  private expand(seeds: LinkedEntity[]): ExpandedNode[] {
    const best = new Map<string, ExpandedNode>()
    const queue: ExpandedNode[] = []
    for (const seed of seeds) {
      const item: ExpandedNode = {
        nodeId: seed.nodeId,
        title: seed.title,
        type: seed.type,
        distance: 0,
        score: seed.score,
        path: [],
      }
      best.set(seed.nodeId, item)
      queue.push(item)
    }
    while (queue.length > 0) {
      queue.sort((a, b) => b.score - a.score)
      const current = queue.shift()
      if (!current || current.distance >= MAX_HOPS) continue
      for (const link of this.adjacency.get(current.nodeId) ?? []) {
        const node = this.nodeById.get(link.otherId)
        if (!node) continue
        const score = current.score * link.weight * HOP_DECAY
        const previous = best.get(link.otherId)
        if (previous && previous.score >= score) continue
        const next: ExpandedNode = {
          nodeId: node.id,
          title: node.title,
          type: node.type,
          distance: current.distance + 1,
          score,
          path: [...current.path, { fromId: link.fromId, type: link.type, toId: link.toId }],
        }
        best.set(node.id, next)
        queue.push(next)
      }
    }
    return [...best.values()].sort((a, b) => b.score - a.score || a.distance - b.distance || a.title.localeCompare(b.title))
  }

  private graphChunkScores(expanded: ExpandedNode[]): Map<string, number> {
    const nodeScore = new Map(expanded.map((node) => [node.nodeId, node.score]))
    const docScore = new Map<string, number>()
    for (const edge of this.edges) {
      if (edge.type === 'EVIDENCED_BY') {
        const score = nodeScore.get(edge.sourceId) ?? 0
        if (score > (docScore.get(edge.targetId) ?? 0)) docScore.set(edge.targetId, score)
      }
      if (edge.type === 'MENTIONED_IN') {
        const score = (nodeScore.get(edge.targetId) ?? 0) * 0.72
        if (score > (docScore.get(edge.sourceId) ?? 0)) docScore.set(edge.sourceId, score)
      }
    }
    const scores = new Map<string, number>()
    for (const chunk of this.chunks) {
      let score = 0
      if (chunk.nodeId) score = Math.max(score, (nodeScore.get(chunk.nodeId) ?? 0) * 0.8)
      if (chunk.documentId) score = Math.max(score, docScore.get(chunk.documentId) ?? 0)
      if (score > 0) scores.set(chunk.id, score)
    }
    return scores
  }

  private mentionEdgesFor(document: DocumentRecord): string[] {
    const haystack = ` ${normalizePhrase(`${document.title}\n${document.body}`)} `
    const linked: string[] = []
    for (const node of this.nodes) {
      const phrases = [node.title, ...node.aliases].map((alias) => normalizePhrase(alias)).filter((alias) => alias.length >= 3)
      const hit = phrases.some((phrase) => haystack.includes(` ${phrase} `))
      if (!hit) continue
      const id = `MENTIONED_IN:${document.id}:${node.id}`
      if (!this.edges.some((edge) => edge.id === id)) {
        this.edges.push({
          id,
          type: 'MENTIONED_IN',
          sourceId: document.id,
          targetId: node.id,
          evidenceChunkId: `${document.id}__0`,
          weight: 0.6,
        })
      }
      linked.push(node.id)
    }
    return linked
  }

  private reindex() {
    this.nodeById = new Map(this.nodes.map((node) => [node.id, node]))
    this.docById = new Map(this.documents.map((doc) => [doc.id, doc]))
    this.chunkById = new Map(this.chunks.map((chunk) => [chunk.id, chunk]))
    this.adjacency = new Map()
    for (const edge of this.edges) {
      if (!TRAVERSAL.has(edge.type)) continue
      if (!this.nodeById.has(edge.sourceId) || !this.nodeById.has(edge.targetId)) continue
      const endpoints = { type: edge.type, weight: edge.weight, fromId: edge.sourceId, toId: edge.targetId }
      pushAdj(this.adjacency, edge.sourceId, { ...endpoints, otherId: edge.targetId })
      pushAdj(this.adjacency, edge.targetId, { ...endpoints, otherId: edge.sourceId })
    }
    this.aliases = []
    for (const node of this.nodes) {
      const pairs = [{ alias: node.title, score: 1 }, ...node.aliases.map((alias) => ({ alias, score: 0.84 }))]
      for (const pair of pairs) {
        const phrase = normalizePhrase(pair.alias)
        if (phrase.length < 3) continue
        this.aliases.push({ nodeId: node.id, alias: pair.alias, phrase, score: pair.score })
      }
    }
    this.aliases.sort((a, b) => b.phrase.length - a.phrase.length || b.score - a.score)
    this.bm25 = new Bm25Index(this.chunks.map((chunk) => ({ id: chunk.id, text: chunk.text })))
  }

  private projectOfChunk(chunk: ChunkRecord | undefined): string | null {
    if (!chunk) return null
    if (chunk.nodeId) return this.nodeById.get(chunk.nodeId)?.projectId ?? null
    if (chunk.documentId) return this.docById.get(chunk.documentId)?.projectId ?? null
    return null
  }

  private passageTitle(chunk: ChunkRecord): string {
    if (chunk.nodeId) return this.nodeById.get(chunk.nodeId)?.title ?? chunk.nodeId
    if (chunk.documentId) return this.docById.get(chunk.documentId)?.title ?? chunk.documentId
    return chunk.id
  }

  private passageKind(chunk: ChunkRecord): string {
    if (chunk.nodeId) return this.nodeById.get(chunk.nodeId)?.type ?? 'record'
    if (chunk.documentId) return this.docById.get(chunk.documentId)?.kind ?? 'document'
    return 'document'
  }

  private documentEvidences(documentId: string, nodeId: string): boolean {
    return this.edges.some(
      (edge) =>
        (edge.type === 'EVIDENCED_BY' && edge.sourceId === nodeId && edge.targetId === documentId) ||
        (edge.type === 'MENTIONED_IN' && edge.sourceId === documentId && edge.targetId === nodeId),
    )
  }
}

function tokenHits(token: string, vocab: Set<string>): boolean {
  if (vocab.has(token)) return true
  const root = stem(token)
  for (const known of vocab) {
    if (stem(known) === root) return true
  }
  return false
}

function stem(token: string): string {
  const next = token.replace(/(ing|ed|es|s)$/i, '')
  return next.length >= 4 ? next : token
}

function residualTokens(question: string, entities: LinkedEntity[]): string[] {
  let working = ` ${normalizePhrase(question)} `
  const matched = [...entities].sort((a, b) => b.matched.length - a.matched.length)
  for (const entity of matched) {
    const phrase = normalizePhrase(entity.matched)
    if (!phrase) continue
    working = working.replace(` ${phrase} `, ' ')
  }
  return tokenize(working)
}

function rankMap(ids: string[]): Map<string, number> {
  return new Map(ids.map((id, index) => [id, index + 1]))
}

function diversify<T>(items: T[], keyOf: (item: T) => string, cap: number): T[] {
  const counts = new Map<string, number>()
  const kept: T[] = []
  const deferred: T[] = []
  for (const item of items) {
    const key = keyOf(item)
    const count = counts.get(key) ?? 0
    if (count >= cap) {
      deferred.push(item)
      continue
    }
    counts.set(key, count + 1)
    kept.push(item)
  }
  return [...kept, ...deferred]
}

function jaccard(left: string[], right: string[]): number {
  const a = new Set(left)
  const b = new Set(right)
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const token of a) if (b.has(token)) inter += 1
  return inter / (a.size + b.size - inter)
}

function ensurePeriod(value: string): string {
  const trimmed = value.trim()
  if (/[.?!]$/.test(trimmed)) return trimmed
  return `${trimmed}.`
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

function pushAdj(map: Map<string, Adjacency[]>, id: string, item: Adjacency) {
  const list = map.get(id)
  if (list) list.push(item)
  else map.set(id, [item])
}

export function makeEdge(type: EdgeType, sourceId: string, targetId: string, weight?: number): GraphEdge {
  return {
    id: `${type}:${sourceId}:${targetId}`,
    type,
    sourceId,
    targetId,
    evidenceChunkId: null,
    weight: weight ?? EDGE_WEIGHT[type],
  }
}

export const EDGE_WEIGHT: Record<EdgeType, number> = {
  SUPERSEDES: 1,
  MITIGATES: 0.95,
  RAISES: 0.92,
  LEARNED_FROM: 0.9,
  DEPENDS_ON: 0.88,
  REJECTS: 0.84,
  USES: 0.72,
  EVIDENCED_BY: 0.8,
  MENTIONED_IN: 0.6,
  OWNED_BY: 0.85,
  AUTHORED: 0.4,
  PART_OF: 0.38,
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`
}
