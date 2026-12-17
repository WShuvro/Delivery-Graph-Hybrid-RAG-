import { tokenize } from './tokenize.js'

interface Posting {
  id: string
  tf: number
  dl: number
}

export interface Bm25Hit {
  id: string
  score: number
}

/**
 * Okapi BM25 over an in-memory inverted index.
 * IDF uses the always-positive form ln(1 + (N - df + 0.5) / (df + 0.5)).
 */
export class Bm25Index {
  private readonly k1: number
  private readonly b: number
  private readonly docCount: number
  private readonly avgdl: number
  private readonly postings = new Map<string, Posting[]>()
  private readonly docLengths = new Map<string, number>()

  constructor(docs: Array<{ id: string; text: string }>, k1 = 1.2, b = 0.75) {
    this.k1 = k1
    this.b = b
    this.docCount = docs.length
    let lengthSum = 0
    for (const doc of docs) {
      const counts = new Map<string, number>()
      for (const token of tokenize(doc.text)) {
        counts.set(token, (counts.get(token) ?? 0) + 1)
      }
      const dl = [...counts.values()].reduce((sum, count) => sum + count, 0)
      this.docLengths.set(doc.id, dl)
      lengthSum += dl
      for (const [term, tf] of counts) {
        const list = this.postings.get(term)
        const posting = { id: doc.id, tf, dl }
        if (list) list.push(posting)
        else this.postings.set(term, [posting])
      }
    }
    this.avgdl = this.docCount === 0 ? 0 : lengthSum / this.docCount
  }

  private idf(term: string): number {
    const df = this.postings.get(term)?.length ?? 0
    if (df === 0 || this.docCount === 0) return 0
    return Math.log(1 + (this.docCount - df + 0.5) / (df + 0.5))
  }

  score(query: string, id: string): number {
    const dl = this.docLengths.get(id)
    if (dl == null || this.avgdl === 0) return 0
    let total = 0
    const seen = new Set<string>()
    for (const term of tokenize(query)) {
      if (seen.has(term)) continue
      seen.add(term)
      const posting = this.postings.get(term)?.find((item) => item.id === id)
      if (!posting) continue
      const idf = this.idf(term)
      const denom = posting.tf + this.k1 * (1 - this.b + this.b * (dl / this.avgdl))
      total += idf * ((posting.tf * (this.k1 + 1)) / denom)
    }
    return total
  }

  search(query: string, limit: number): Bm25Hit[] {
    const scores = new Map<string, number>()
    const seen = new Set<string>()
    for (const term of tokenize(query)) {
      if (seen.has(term)) continue
      seen.add(term)
      const idf = this.idf(term)
      if (idf === 0) continue
      for (const posting of this.postings.get(term) ?? []) {
        const denom =
          posting.tf + this.k1 * (1 - this.b + this.b * (posting.dl / this.avgdl || 1))
        const add = idf * ((posting.tf * (this.k1 + 1)) / denom)
        scores.set(posting.id, (scores.get(posting.id) ?? 0) + add)
      }
    }
    return [...scores.entries()]
      .map(([id, score]) => ({ id, score }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, limit)
  }
}
