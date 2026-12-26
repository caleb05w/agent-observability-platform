// Structural sharing for polled data: the parts of `next` that equal `prev` are replaced by `prev`'s own objects, so
// unchanged data keeps its identity. A component (or memo) that compares by reference then skips work when a poll
// brings nothing new. Returns `prev` itself when the two are equal.
export function share<T>(prev: T, next: T): T {
  if (Object.is(prev, next)) return prev
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') return next
  if (Array.isArray(prev) !== Array.isArray(next)) return next
  if (Array.isArray(prev)) {
    const a = next as unknown as unknown[], p = prev as unknown as unknown[]
    let same = a.length === p.length
    const out = a.map((v, i) => { const s = i < p.length ? share(p[i], v) : v; if (s !== p[i]) same = false; return s })
    return (same ? prev : out) as T
  }
  if (Object.getPrototypeOf(next) !== Object.prototype || Object.getPrototypeOf(prev) !== Object.prototype) return next
  const p = prev as Record<string, unknown>, n = next as Record<string, unknown>
  const keys = Object.keys(n)
  let same = keys.length === Object.keys(p).length
  const out: Record<string, unknown> = {}
  for (const k of keys) { const s = k in p ? share(p[k], n[k]) : n[k]; if (s !== p[k] || !(k in p)) same = false; out[k] = s }
  return (same ? prev : out) as T
}
