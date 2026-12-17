import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openStore } from '../db/store.js'
import { SEED_VERSION } from '../engine/types.js'
import { KnowledgeBase } from '../engine/knowledge-base.js'
import { buildCorpus } from '../seed/corpus.js'
import { createApp, loadEmbeddings, type AppState } from './app.js'

loadLocalEnv()

function loadLocalEnv() {
  const path = resolve('.env')
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    if (process.env[key]) continue
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    process.env[key] = value
  }
}

const dataPath = resolve(process.env.DATA_PATH ?? './data/delivery.sqlite')
const store = openStore(dataPath)
const existing = store.loadCorpus()
const kb =
  existing && existing.version === SEED_VERSION
    ? new KnowledgeBase(existing)
    : new KnowledgeBase(buildCorpus())
if (!existing || existing.version !== SEED_VERSION) store.saveCorpus(kb.snapshot())

const state: AppState = { kb, store, vectors: new Map(), embeddingError: null }
const app = createApp(state)

if (process.env.NODE_ENV === 'production') {
  const clientRoot = resolve('dist/client')
  app.use(
    '/*',
    serveStatic({
      root: clientRoot,
    }),
  )
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api')) return c.json({ error: 'Not found.' }, 404)
    const html = readFileSync(resolve(clientRoot, 'index.html'), 'utf8')
    return c.html(html)
  })
}

const port = Number(process.env.PORT ?? 8787)
const hostname = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')

loadEmbeddings(state)
  .catch((error: unknown) => {
    state.embeddingError = error instanceof Error ? error.message : 'Embedding setup failed.'
  })
  .finally(() => {
    serve({ fetch: app.fetch, port, hostname }, () => {
      const stats = kb.stats()
      console.log(`Delivery Graph API http://${hostname}:${port}`)
      console.log(`${stats.nodes} records · ${stats.edges} relationships · ${stats.documents} documents · ${stats.chunks} passages`)
    })
  })
