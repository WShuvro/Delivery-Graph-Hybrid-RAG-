import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KnowledgeBase } from '../src/engine/knowledge-base.js'
import { buildCorpus } from '../src/seed/corpus.js'

test('an ingested note is searchable and linked to mentioned records', () => {
  const kb = new KnowledgeBase(buildCorpus())
  const result = kb.ingest({
    title: 'Simulation Wrap Up Email note',
    projectId: 'p-fieldnote',
    kind: 'note',
    authoredAt: '2026-12-01',
    body: 'The Simulation Wrap Up Email on Propelhealth Forward in Next.js must show the preview build time before the task is closed. The Simulation Wrap Up Email is not an Aveeno concern.',
  })
  assert.ok(result.linkedNodeIds.includes('s-keycloak'))
  assert.ok(result.linkedNodeIds.includes('p-fieldnote'))
  const retrieval = kb.retrieve('What does the Simulation Wrap Up Email require before the task is closed?')
  assert.equal(retrieval.mode, 'answer')
  assert.ok(retrieval.passages.some((passage) => passage.documentId === result.documentId))
  const draft = kb.compose(retrieval)
  assert.match(draft.text, /Simulation Wrap Up Email/i)
  assert.ok(draft.citationIds.some((id) => id.startsWith(result.documentId)))
})

test('ingesting a decision adds a graph node that can be briefed', () => {
  const kb = new KnowledgeBase(buildCorpus())
  const result = kb.ingest({
    title: 'Propelhealth forward page change',
    projectId: 'p-fieldnote',
    kind: 'decision',
    authoredAt: '2026-12-02',
    createRecord: 'decision',
    body: 'The Propelhealth forward page change waits when the DXP shared pipeline is down. The page is not pasted into another tool.',
  })
  assert.ok(result.nodeId)
  const node = kb.getNode(result.nodeId ?? '')
  assert.equal(node?.type, 'decision')
  const retrieval = kb.retrieve('Propelhealth forward page change')
  assert.equal(retrieval.mode, 'briefing')
  const draft = kb.compose(retrieval)
  assert.match(draft.text, /forward page change/i)
})
