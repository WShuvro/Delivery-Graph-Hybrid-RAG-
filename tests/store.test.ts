import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { KnowledgeBase } from '../src/engine/knowledge-base.js'
import { openStore } from '../src/db/store.js'
import { buildCorpus } from '../src/seed/corpus.js'

test('sqlite round-trips the corpus and a retrieval', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delivery-graph-'))
  const store = openStore(join(dir, 'delivery.sqlite'))
  const kb = new KnowledgeBase(buildCorpus())
  store.saveCorpus(kb.snapshot())
  const loaded = store.loadCorpus()
  assert.ok(loaded)
  assert.equal(loaded.nodes.length, kb.snapshot().nodes.length)
  assert.equal(loaded.documents.length, kb.snapshot().documents.length)
  assert.equal(loaded.chunks.length, kb.snapshot().chunks.length)

  const retrieval = kb.retrieve('Why was an Aveeno-only CMS rejected?')
  store.saveRetrieval(retrieval)
  const again = store.getRetrieval(retrieval.id)
  assert.equal(again?.question, retrieval.question)
  assert.equal(again?.passages.length, retrieval.passages.length)
  store.close()
})
