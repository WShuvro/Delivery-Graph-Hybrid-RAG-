import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyGrounding } from '../src/engine/ground.js'
import { knowledgeBase } from './helpers.js'

test('the payload-hash answer cites Aveeno records and names the content task id', () => {
  const kb = knowledgeBase()
  const retrieval = kb.retrieve('Why was the payload-hash publish check abandoned for Aveeno?')
  const draft = kb.compose(retrieval)
  assert.equal(draft.mode, 'extractive')
  assert.equal(draft.grounded, true)
  assert.match(draft.text, /content task id/i)
  assert.match(draft.text, /\[/)
  const citedDocs = new Set(
    draft.citationIds.map((id) => retrieval.passages.find((passage) => passage.chunkId === id)?.documentId),
  )
  for (const docId of citedDocs) {
    if (!docId) continue
    assert.match(docId, /adr-021|adr-018|inc-441|replay|risk-q3/)
  }
})

test('Next.js answer records WordPress as the rejected spike', () => {
  const kb = knowledgeBase()
  const retrieval = kb.retrieve('Why is Propelhealth Forward built in Next.js instead of WordPress?')
  const draft = kb.compose(retrieval)
  assert.match(draft.text, /Next\.js/)
  assert.match(draft.text, /WordPress/)
  assert.equal(draft.grounded, true)
})

test('unknown questions refuse and do not invent a citation', () => {
  const kb = knowledgeBase()
  const retrieval = kb.retrieve('What is the budget code for the Dubai office relocation?')
  const draft = kb.compose(retrieval)
  assert.equal(draft.mode, 'refusal')
  assert.equal(draft.citationIds.length, 0)
  assert.match(draft.text, /does not contain/i)
  assert.doesNotMatch(draft.text, /\$\d/)
})

test('a personal question about a known person still refuses', () => {
  const kb = knowledgeBase()
  const retrieval = kb.retrieve("What is Mira Chen's favorite tea?")
  const draft = kb.compose(retrieval)
  assert.equal(retrieval.mode, 'refusal')
  assert.match(draft.text, /Mira Chen/)
  assert.doesNotMatch(draft.text, /tea is/i)
})

test('grounding accepts several ids inside one pair of brackets', () => {
  const checked = verifyGrounding(
    'The content task id replaced the hash [doc-adr-021__0, doc-adr-018__0].',
    new Set(['doc-adr-021__0', 'doc-adr-018__0']),
  )
  assert.deepEqual(checked.citationIds, ['doc-adr-021__0', 'doc-adr-018__0'])
  assert.equal(checked.droppedSentences, 0)
  assert.match(checked.text, /\[doc-adr-021__0\] \[doc-adr-018__0\]/)
})

test('grounding drops invented citations and uncited claims', () => {
  const checked = verifyGrounding(
    'The host sends a content task id. [doc-adr-021__0] The Dubai budget code is 44. [made-up] A second uncited claim arrived today.',
    new Set(['doc-adr-021__0']),
  )
  assert.equal(checked.droppedSentences, 2)
  assert.deepEqual(checked.citationIds, ['doc-adr-021__0'])
  assert.match(checked.text, /content task id/)
  assert.doesNotMatch(checked.text, /Dubai/)
})
