export function cosine(a: Float32Array, b: Float32Array): number {
  const length = Math.min(a.length, b.length)
  let dot = 0
  let left = 0
  let right = 0
  for (let i = 0; i < length; i += 1) {
    const av = a[i] ?? 0
    const bv = b[i] ?? 0
    dot += av * bv
    left += av * av
    right += bv * bv
  }
  const denom = Math.sqrt(left) * Math.sqrt(right)
  if (denom === 0) return 0
  return dot / denom
}

export function rankByVector(
  query: Float32Array,
  vectors: Map<string, Float32Array>,
  limit: number,
): Array<{ id: string; score: number }> {
  const hits: Array<{ id: string; score: number }> = []
  for (const [id, vector] of vectors) {
    const score = cosine(query, vector)
    if (score > 0) hits.push({ id, score })
  }
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return hits.slice(0, limit)
}

export function floatsToBytes(vector: number[]): Uint8Array {
  const copy = new Float32Array(vector)
  return new Uint8Array(copy.buffer)
}

export function bytesToFloats(value: Uint8Array): Float32Array {
  const out = new Float32Array(value.byteLength / 4)
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = view.getFloat32(i * 4, true)
  }
  return out
}
