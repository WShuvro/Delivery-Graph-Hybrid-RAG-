import { KnowledgeBase } from '../src/engine/knowledge-base.js'
import { buildCorpus } from '../src/seed/corpus.js'

let cached: KnowledgeBase | null = null

export function knowledgeBase(): KnowledgeBase {
  if (!cached) cached = new KnowledgeBase(buildCorpus())
  return cached
}
