import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RESEARCH_QUESTIONS } from '../src/engine/questions.js'
import { knowledgeBase } from './helpers.js'

test('research questions retrieve the expected record or refuse', () => {
  const rows = knowledgeBase().grade(RESEARCH_QUESTIONS)
  const failed = rows.filter((row) => !row.pass)
  assert.deepEqual(
    failed.map((row) => ({ id: row.id, detail: row.detail, top: row.topTitles, refused: row.refused })),
    [],
  )
})

test('payload-hash question walks the supersedes edge to the current decision', () => {
  const retrieval = knowledgeBase().retrieve('Why was the payload-hash publish check abandoned for Aveeno?')
  const ids = new Set(retrieval.expanded.map((node) => node.nodeId))
  assert.equal(retrieval.mode, 'answer')
  assert.ok(ids.has('d-harbor-hash'))
  assert.ok(ids.has('d-harbor-idem'))
  const hash = retrieval.expanded.find((node) => node.nodeId === 'd-harbor-hash')
  const current = retrieval.expanded.find((node) => node.nodeId === 'd-harbor-idem')
  assert.ok(hash)
  assert.ok(current)
  assert.ok(current.path.some((step) => step.type === 'SUPERSEDES' && step.fromId === 'd-harbor-idem' && step.toId === 'd-harbor-hash'))
})

test('Mira Chen open risks outrank an unrelated open risk', () => {
  const retrieval = knowledgeBase().retrieve('Which open risks sit with Mira Chen?')
  const upcaster = retrieval.expanded.find((node) => node.nodeId === 'r-harbor-upcaster')
  const stale = retrieval.expanded.find((node) => node.nodeId === 'r-field-stale')
  assert.ok(upcaster)
  assert.ok(!stale || upcaster.score > stale.score)
})

test('a project-only question briefs from the graph instead of refusing', () => {
  const retrieval = knowledgeBase().retrieve('Avengers')
  assert.equal(retrieval.mode, 'briefing')
  assert.ok(retrieval.entities.some((entity) => entity.nodeId === 'p-harbor'))
})
