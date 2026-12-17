export function chunkText(text: string, target = 680): string[] {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  if (paragraphs.length === 0) return []
  const chunks: string[] = []
  let buffer = ''
  for (const paragraph of paragraphs) {
    const next = buffer ? `${buffer}\n\n${paragraph}` : paragraph
    if (buffer && next.length > target) {
      chunks.push(buffer)
      buffer = `${overlapTail(buffer)}\n\n${paragraph}`
    } else {
      buffer = next
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim())
  return chunks
}

function overlapTail(buffer: string): string {
  const tail = buffer.slice(Math.max(0, buffer.length - 180))
  const sentence = tail.search(/[.?!]\s+/)
  if (sentence >= 0 && sentence < tail.length - 24) return tail.slice(sentence + 1).trim()
  const space = tail.indexOf(' ')
  return (space > 0 ? tail.slice(space + 1) : tail).trim()
}
