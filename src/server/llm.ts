import type { RankedPassage } from '../engine/types.js'

export function modelConfigured(): boolean {
  return Boolean(process.env.LLM_API_KEY && process.env.LLM_MODEL)
}

export function modelProvider(): 'gemini' | 'openai' | 'other' | null {
  if (!modelConfigured()) return null
  const base = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1').toLowerCase()
  if (base.includes('googleapis')) return 'gemini'
  if (base.includes('openai.com')) return 'openai'
  return 'other'
}

export function embeddingModel(): string | null {
  const model = process.env.EMBEDDING_MODEL?.trim()
  if (!model || !process.env.LLM_API_KEY) return null
  return model
}

export async function synthesize(question: string, passages: RankedPassage[]): Promise<string> {
  const base = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '')
  const sources = passages
    .map((passage) => `[${passage.chunkId}] (${passage.kind} · ${passage.documentTitle})\n${passage.text}`)
    .join('\n\n')
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(25000),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.LLM_API_KEY ?? ''}`,
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL,
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content: [
            'You are the record agent for Delivery Graph. The knowledge map has already been searched.',
            'Answer only from the sources below. If they do not contain the answer, reply exactly: The delivery record does not contain that.',
            'Every factual sentence must end with one or more citation ids copied from the sources, in square brackets.',
            'Do not invent citation ids. Do not use a source you did not rely on.',
            'Write 70 to 160 words of plain prose for a tech lead.',
          ].join(' '),
        },
        {
          role: 'user',
          content: `Question: ${question}\n\nSources:\n${sources}`,
        },
      ],
    }),
  })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`Model request failed (${response.status}): ${detail.slice(0, 240)}`)
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const text = payload.choices?.[0]?.message?.content?.trim()
  if (!text) throw new Error('Model returned an empty answer.')
  return text
}

export async function embedTexts(texts: string[], model: string): Promise<number[][]> {
  const base = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '')
  const response = await fetch(`${base}/embeddings`, {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.LLM_API_KEY ?? ''}`,
    },
    body: JSON.stringify({ model, input: texts }),
  })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`Embedding request failed (${response.status}): ${detail.slice(0, 240)}`)
  }
  const payload = (await response.json()) as { data?: Array<{ index: number; embedding: number[] }> }
  const rows = payload.data ?? []
  const ordered = new Array<number[]>(texts.length)
  for (const row of rows) ordered[row.index] = row.embedding
  if (ordered.some((row) => !row)) throw new Error('Embedding response did not cover every input.')
  return ordered
}
