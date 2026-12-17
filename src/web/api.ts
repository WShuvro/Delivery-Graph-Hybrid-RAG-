import type { AnswerResponse, EvalRow, NodeType, RetrievalResult } from '../engine/types.js'

export interface Health {
  ok: boolean
  model: boolean
  provider: 'gemini' | 'openai' | 'other' | null
  agent: string
  embeddings: boolean
  embeddingError: string | null
}

export interface AgentStep {
  name: string
  summary: string
}

export interface AgentResponse {
  agent: 'record'
  ran: boolean
  reason: string | null
  steps: AgentStep[]
  retrieval: RetrievalResult
  answer: AnswerResponse
}

export interface Stats {
  nodes: number
  edges: number
  documents: number
  chunks: number
  projects: Array<{ id: string; title: string }>
}

export interface GraphPayload {
  nodes: Array<{ id: string; type: NodeType; title: string; projectId: string | null }>
  edges: Array<{ id: string; source: string; target: string; type: string }>
}

export interface Dossier {
  node: {
    id: string
    type: NodeType
    title: string
    summary: string
    projectId: string | null
    properties: Record<string, string>
  }
  relations: Array<{
    edgeId: string
    type: string
    direction: string
    otherId: string
    otherTitle: string
    otherType: string
  }>
  sources: Array<{ chunkId: string; text: string; title: string }>
}

export interface RecordRow {
  id: string
  type: NodeType
  title: string
  summary: string
  projectId: string | null
  project: string | null
  status: string | null
  date: string | null
  owner: string | null
  severity: string | null
  adr: string | null
  role: string | null
}

export interface QuestionItem {
  id: string
  question: string
  expectRefusal: boolean
}

export interface IngestResponse {
  documentId: string
  nodeId: string | null
  chunkCount: number
  linked: Array<{ id: string; title: string; type: string }>
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new Error(body.error ?? response.statusText)
  return body as T
}

export function retrieve(question: string, projectId: string | null) {
  return api<RetrievalResult>('/api/retrieve', {
    method: 'POST',
    body: JSON.stringify({ question, projectId }),
  })
}

export function askAgent(question: string, projectId: string | null) {
  return api<AgentResponse>('/api/agent', {
    method: 'POST',
    body: JSON.stringify({ question, projectId }),
  })
}

export function answer(retrievalId: string, prefer: 'model' | 'extractive') {
  return api<AnswerResponse>('/api/answer', {
    method: 'POST',
    body: JSON.stringify({ retrievalId, prefer }),
  })
}

export function loadStats() {
  return api<Stats>('/api/stats')
}

export function loadHealth() {
  return api<Health>('/api/health')
}

export function loadGraph() {
  return api<GraphPayload>('/api/graph')
}

export function loadNode(id: string) {
  return api<Dossier>(`/api/nodes/${encodeURIComponent(id)}`)
}

export function loadRecords(type?: string) {
  const query = type ? `?type=${encodeURIComponent(type)}` : ''
  return api<{ records: RecordRow[] }>(`/api/records${query}`)
}

export function loadQuestions() {
  return api<{ questions: QuestionItem[] }>('/api/questions')
}

export function runEvaluation() {
  return api<{ passed: number; total: number; rows: EvalRow[] }>('/api/evaluate', { method: 'POST' })
}

export function ingestDocument(input: {
  title: string
  projectId: string | null
  kind: string
  body: string
  authoredAt: string
  createRecord: 'decision' | 'risk' | null
}) {
  return api<IngestResponse>('/api/documents', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}
