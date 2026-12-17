import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { bytesToFloats, floatsToBytes } from '../engine/vector.js'
import type { ChunkRecord, Corpus, DocumentRecord, EdgeType, GraphEdge, GraphNode, NodeType, RetrievalResult } from '../engine/types.js'

interface NodeRow {
  id: string
  type: NodeType
  title: string
  summary: string
  aliases: string
  project_id: string | null
  properties: string
}

interface EdgeRow {
  id: string
  type: EdgeType
  source_id: string
  target_id: string
  evidence_chunk_id: string | null
  weight: number
}

interface DocumentRow {
  id: string
  project_id: string | null
  title: string
  kind: string
  body: string
  authored_at: string
  origin: 'seed' | 'user'
}

interface ChunkRow {
  id: string
  document_id: string | null
  node_id: string | null
  ordinal: number
  text: string
}

interface RetrievalRow {
  id: string
  payload: string
}

interface EmbeddingRow {
  chunk_id: string
  vector: Uint8Array
}

export interface Store {
  loadCorpus(): Corpus | null
  saveCorpus(corpus: Corpus): void
  saveRetrieval(retrieval: RetrievalResult): void
  getRetrieval(id: string): RetrievalResult | null
  saveEmbeddings(model: string, vectors: Map<string, Float32Array>): void
  loadEmbeddings(model: string): Map<string, Float32Array>
  close(): void
}

export function openStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS nodes (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      aliases TEXT NOT NULL,
      project_id TEXT,
      properties TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS edges (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      evidence_chunk_id TEXT,
      weight REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      body TEXT NOT NULL,
      authored_at TEXT NOT NULL,
      origin TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT,
      node_id TEXT,
      ordinal INTEGER NOT NULL,
      text TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS retrievals (
      id TEXT PRIMARY KEY,
      question TEXT NOT NULL,
      created_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS embeddings (
      chunk_id TEXT NOT NULL,
      model TEXT NOT NULL,
      vector BLOB NOT NULL,
      PRIMARY KEY (chunk_id, model)
    );
  `)

  const statements = {
    nodes: db.prepare('SELECT id, type, title, summary, aliases, project_id, properties FROM nodes'),
    edges: db.prepare('SELECT id, type, source_id, target_id, evidence_chunk_id, weight FROM edges'),
    documents: db.prepare('SELECT id, project_id, title, kind, body, authored_at, origin FROM documents'),
    chunks: db.prepare('SELECT id, document_id, node_id, ordinal, text FROM chunks'),
    version: db.prepare('SELECT value FROM meta WHERE key = ?'),
    retrieval: db.prepare('SELECT id, payload FROM retrievals WHERE id = ?'),
    embeddings: db.prepare('SELECT chunk_id, vector FROM embeddings WHERE model = ?'),
  }

  function transaction(work: () => void) {
    db.exec('BEGIN')
    try {
      work()
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return {
    loadCorpus() {
      const versionRow = statements.version.get(String('version')) as { value: string } | undefined
      const nodes = (statements.nodes.all() as unknown as NodeRow[]).map(toNode)
      if (!versionRow || nodes.length === 0) return null
      return {
        version: Number(versionRow.value),
        nodes,
        edges: (statements.edges.all() as unknown as EdgeRow[]).map(toEdge),
        documents: (statements.documents.all() as unknown as DocumentRow[]).map(toDocument),
        chunks: (statements.chunks.all() as unknown as ChunkRow[]).map(toChunk),
      }
    },
    saveCorpus(corpus) {
      transaction(() => {
        db.exec('DELETE FROM nodes; DELETE FROM edges; DELETE FROM documents; DELETE FROM chunks;')
        const insertNode = db.prepare(
          'INSERT INTO nodes (id, type, title, summary, aliases, project_id, properties) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        const insertEdge = db.prepare(
          'INSERT INTO edges (id, type, source_id, target_id, evidence_chunk_id, weight) VALUES (?, ?, ?, ?, ?, ?)',
        )
        const insertDoc = db.prepare(
          'INSERT INTO documents (id, project_id, title, kind, body, authored_at, origin) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        const insertChunk = db.prepare(
          'INSERT INTO chunks (id, document_id, node_id, ordinal, text) VALUES (?, ?, ?, ?, ?)',
        )
        for (const item of corpus.nodes) {
          insertNode.run(item.id, item.type, item.title, item.summary, JSON.stringify(item.aliases), item.projectId, JSON.stringify(item.properties))
        }
        for (const item of corpus.edges) {
          insertEdge.run(item.id, item.type, item.sourceId, item.targetId, item.evidenceChunkId, item.weight)
        }
        for (const item of corpus.documents) {
          insertDoc.run(item.id, item.projectId, item.title, item.kind, item.body, item.authoredAt, item.origin)
        }
        for (const item of corpus.chunks) {
          insertChunk.run(item.id, item.documentId, item.nodeId, item.ordinal, item.text)
        }
        db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'version',
          String(corpus.version),
        )
      })
    },
    saveRetrieval(retrieval) {
      db.prepare(
        'INSERT INTO retrievals (id, question, created_at, payload) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload',
      ).run(retrieval.id, retrieval.question, retrieval.createdAt, JSON.stringify(retrieval))
      db.prepare(
        'DELETE FROM retrievals WHERE id NOT IN (SELECT id FROM retrievals ORDER BY created_at DESC LIMIT 40)',
      ).run()
    },
    getRetrieval(id) {
      const row = statements.retrieval.get(id) as RetrievalRow | undefined
      if (!row) return null
      return JSON.parse(row.payload) as RetrievalResult
    },
    saveEmbeddings(model, vectors) {
      transaction(() => {
        const insert = db.prepare(
          'INSERT INTO embeddings (chunk_id, model, vector) VALUES (?, ?, ?) ON CONFLICT(chunk_id, model) DO UPDATE SET vector = excluded.vector',
        )
        for (const [chunkId, vector] of vectors) {
          insert.run(chunkId, model, floatsToBytes(Array.from(vector)))
        }
      })
    },
    loadEmbeddings(model) {
      const rows = statements.embeddings.all(model) as unknown as EmbeddingRow[]
      const vectors = new Map<string, Float32Array>()
      for (const row of rows) {
        const bytes = row.vector instanceof Uint8Array ? row.vector : new Uint8Array(row.vector)
        vectors.set(row.chunk_id, bytesToFloats(bytes))
      }
      return vectors
    },
    close() {
      db.close()
    },
  }
}

function toNode(row: NodeRow): GraphNode {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    summary: row.summary,
    aliases: JSON.parse(row.aliases) as string[],
    projectId: row.project_id,
    properties: JSON.parse(row.properties) as Record<string, string>,
  }
}

function toEdge(row: EdgeRow): GraphEdge {
  return {
    id: row.id,
    type: row.type,
    sourceId: row.source_id,
    targetId: row.target_id,
    evidenceChunkId: row.evidence_chunk_id,
    weight: row.weight,
  }
}

function toDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    kind: row.kind,
    body: row.body,
    authoredAt: row.authored_at,
    origin: row.origin,
  }
}

function toChunk(row: ChunkRow): ChunkRecord {
  return {
    id: row.id,
    documentId: row.document_id,
    nodeId: row.node_id,
    ordinal: row.ordinal,
    text: row.text,
  }
}
