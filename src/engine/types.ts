export const SEED_VERSION = 3

export type NodeType =
  | 'project'
  | 'product'
  | 'decision'
  | 'risk'
  | 'lesson'
  | 'person'
  | 'system'

export type EdgeType =
  | 'SUPERSEDES'
  | 'MITIGATES'
  | 'RAISES'
  | 'LEARNED_FROM'
  | 'DEPENDS_ON'
  | 'REJECTS'
  | 'USES'
  | 'OWNED_BY'
  | 'PART_OF'
  | 'EVIDENCED_BY'
  | 'MENTIONED_IN'
  | 'AUTHORED'

export interface GraphNode {
  id: string
  type: NodeType
  title: string
  summary: string
  aliases: string[]
  projectId: string | null
  properties: Record<string, string>
}

export interface GraphEdge {
  id: string
  type: EdgeType
  sourceId: string
  targetId: string
  evidenceChunkId: string | null
  weight: number
}

export interface DocumentRecord {
  id: string
  projectId: string | null
  title: string
  kind: string
  body: string
  authoredAt: string
  origin: 'seed' | 'user'
}

export interface ChunkRecord {
  id: string
  documentId: string | null
  nodeId: string | null
  ordinal: number
  text: string
}

export interface Corpus {
  version: number
  nodes: GraphNode[]
  edges: GraphEdge[]
  documents: DocumentRecord[]
  chunks: ChunkRecord[]
}

export interface LinkedEntity {
  nodeId: string
  title: string
  type: NodeType
  score: number
  matched: string
}

export interface ExpandedNode {
  nodeId: string
  title: string
  type: NodeType
  distance: number
  score: number
  path: Array<{ fromId: string; type: EdgeType; toId: string }>
}

export interface RankedPassage {
  chunkId: string
  documentId: string | null
  nodeId: string | null
  documentTitle: string
  projectId: string | null
  kind: string
  text: string
  bm25: number
  graph: number
  dense: number
  fused: number
  ranks: { bm25?: number; graph?: number; dense?: number }
}

export interface RetrievalResult {
  id: string
  question: string
  createdAt: string
  entities: LinkedEntity[]
  expanded: ExpandedNode[]
  passages: RankedPassage[]
  mode: 'answer' | 'briefing' | 'refusal'
  refusal: string | null
  channels: Array<'bm25' | 'graph' | 'dense'>
  projectBias: string | null
}

export interface AnswerDraft {
  mode: 'extractive' | 'briefing' | 'refusal'
  text: string
  citationIds: string[]
  grounded: boolean
}

export interface CitationView {
  chunkId: string
  label: string
  kind: string
  projectTitle: string | null
  text: string
  nodeId: string | null
  documentId: string | null
}

export interface AnswerResponse {
  retrievalId: string
  mode: 'extractive' | 'briefing' | 'model' | 'refusal'
  text: string
  grounded: boolean
  citations: CitationView[]
  droppedSentences: number
  warning: string | null
}

export interface ResearchQuestion {
  id: string
  question: string
  expectDocuments: string[]
  expectNodes: string[]
  expectRefusal: boolean
}

export interface EvalRow {
  id: string
  question: string
  expectRefusal: boolean
  refused: boolean
  hitDocuments: string[]
  hitNodes: string[]
  topTitles: string[]
  pass: boolean
  detail: string
  ms: number
}
