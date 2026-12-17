const STOP = new Set(
  `a an the of to and or for in on at by with from as is are was were be been being it this that those these we our their they you your not into over after before than then so if but about why how what which who when where does did do can could should would its his her she him them any all per via also most such between across during while because into onto within without just than each both few more other same only own too very will just`.split(
    /\s+/,
  ),
)

export function normalizePhrase(value: string): string {
  return value
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokenize(value: string): string[] {
  const normalized = value
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/\b([a-z]{2,})-(\d{2,})\b/g, '$1$2')
  return normalized
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP.has(token))
}

export function sentencesOf(value: string): string[] {
  const flat = value.replace(/\s+/g, ' ').trim()
  if (!flat) return []
  return flat
    .split(/(?<=[.?!])\s+(?=[A-Z0-9"“])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 35)
}
