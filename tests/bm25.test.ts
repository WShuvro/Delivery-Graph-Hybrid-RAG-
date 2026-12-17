import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bm25Index } from '../src/engine/bm25.js'

test('BM25 ranks the distinctive document first', () => {
  const index = new Bm25Index([
    { id: 'a', text: 'Harbor Ledger abandoned payload hash idempotency after the duplicate posting incident.' },
    { id: 'b', text: 'Fieldnote queues job completion with an action id when the upload is flaky.' },
    { id: 'c', text: 'Lumen claims need a human approver above the threshold.' },
  ])
  const hits = index.search('payload hash idempotency Harbor', 3)
  assert.equal(hits[0]?.id, 'a')
  assert.ok((hits[0]?.score ?? 0) > (hits[1]?.score ?? 0))
})

test('BM25 ignores a query with no shared terms', () => {
  const index = new Bm25Index([{ id: 'a', text: 'Keycloak is the workforce directory.' }])
  assert.deepEqual(index.search('dubai relocation budget', 5), [])
})
