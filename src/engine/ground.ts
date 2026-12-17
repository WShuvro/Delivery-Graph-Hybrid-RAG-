const CITATION = /\[([a-zA-Z0-9_,\s-]+)\]/g

export function citationIdsIn(text: string): string[] {
  return [...text.matchAll(CITATION)].flatMap((match) =>
    (match[1] ?? '')
      .split(/[\s,]+/)
      .map((id) => id.trim())
      .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id)),
  )
}

export function verifyGrounding(
  answer: string,
  allowed: Set<string>,
): { text: string; citationIds: string[]; droppedSentences: number } {
  const claims = splitClaims(answer)
  const kept: string[] = []
  let droppedSentences = 0
  for (const claim of claims) {
    const valid = [...new Set(claim.ids.filter((id) => allowed.has(id)))]
    if (valid.length === 0) {
      if (/^the delivery record does not contain/i.test(claim.text)) kept.push(claim.text)
      else if (claim.text) droppedSentences += 1
      continue
    }
    kept.push(`${claim.text} ${valid.map((id) => `[${id}]`).join(' ')}`.trim())
  }
  const text = kept.join(' ').replace(/\s+/g, ' ').trim()
  return { text, citationIds: [...new Set(citationIdsIn(text))], droppedSentences }
}

function splitClaims(answer: string): Array<{ text: string; ids: string[] }> {
  const parts = answer
    .split(/(?<=[.?!])\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const claims: Array<{ text: string; ids: string[] }> = []
  for (const part of parts) {
    const leading = part.match(/^(?:\[[a-zA-Z0-9_-]+\]\s*)+/)
    let rest = part
    if (leading?.[0] && claims.length > 0) {
      claims[claims.length - 1]?.ids.push(...citationIdsIn(leading[0]))
      rest = part.slice(leading[0].length).trim()
    }
    const inline = citationIdsIn(rest)
    const text = rest.replace(CITATION, ' ').replace(/\s+/g, ' ').trim()
    if (!text) {
      claims[claims.length - 1]?.ids.push(...inline)
      continue
    }
    claims.push({ text, ids: inline })
  }
  return claims
}
