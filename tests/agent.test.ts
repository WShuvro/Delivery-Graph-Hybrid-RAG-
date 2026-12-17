import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runRecordAgent } from '../src/server/agent.js'
import type { RankedPassage } from '../src/engine/types.js'
import { knowledgeBase } from './helpers.js'

const noDense = async () => null

test('the record agent searches the map before the model writes', async () => {
  const kb = knowledgeBase()
  const question = 'Why was the payload-hash publish check abandoned for Aveeno?'
  let sawPassages = false
  const write = async (_question: string, passages: RankedPassage[]) => {
    sawPassages = passages.length > 0
    const chunkId = passages[0]?.chunkId
    assert.ok(chunkId)
    return `The old publish check was replaced. [${chunkId}]`
  }
  const run = await runRecordAgent({ question, projectId: null, kb, denseFor: noDense, write })
  assert.equal(sawPassages, true)
  assert.equal(run.ran, true)
  assert.equal(run.steps[0]?.name, 'search_map')
  assert.equal(run.steps[1]?.name, 'write_answer')
  assert.match(run.steps[0]?.summary ?? '', /replaced decision/i)
  assert.equal(run.answer.mode, 'model')
  assert.equal(run.answer.grounded, true)
  assert.ok(run.retrieval.passages.some((passage) => passage.chunkId === run.answer.citations[0]?.chunkId))
})

test('the record agent refuses without calling the model when the note is absent', async () => {
  const kb = knowledgeBase()
  let called = false
  const write = async () => {
    called = true
    return 'Tea is mentioned. [made-up]'
  }
  const run = await runRecordAgent({
    question: "What is Mira Chen's favorite tea?",
    projectId: null,
    kb,
    denseFor: noDense,
    write,
  })
  assert.equal(called, false)
  assert.equal(run.ran, true)
  assert.equal(run.answer.mode, 'refusal')
  assert.match(run.answer.text, /does not contain/i)
  assert.equal(run.answer.citations.length, 0)
})

test('a made-up citation is dropped and the copied sentences are kept', async () => {
  const kb = knowledgeBase()
  const write = async () => 'The Dubai budget code is 44. [made-up]'
  const run = await runRecordAgent({
    question: 'Why was the payload-hash publish check abandoned for Aveeno?',
    projectId: null,
    kb,
    denseFor: noDense,
    write,
  })
  assert.equal(run.ran, true)
  assert.equal(run.answer.mode, 'extractive')
  assert.match(run.answer.warning ?? '', /no valid citations/)
  assert.doesNotMatch(run.answer.text, /Dubai/)
  assert.match(run.answer.text, /\[/)
})

test('without a model the agent still searches and copies the notes', async () => {
  const kb = knowledgeBase()
  const run = await runRecordAgent({
    question: 'Why is Propelhealth Forward built in Next.js instead of WordPress?',
    projectId: null,
    kb,
    denseFor: noDense,
    write: null,
  })
  assert.equal(run.ran, false)
  assert.equal(run.steps[0]?.name, 'search_map')
  assert.match(run.steps[1]?.summary ?? '', /copied from the notes/i)
  assert.equal(run.answer.grounded, true)
  assert.match(run.answer.text, /Next\.js/)
})
