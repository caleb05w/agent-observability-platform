import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { gzip } from 'node:zlib'
import { livePath } from './paths.mjs'

const GZIP_MIN_BYTES = 64 * 1024 // smaller bodies aren't worth compressing on a local connection
const GZIP_LEVEL = 4 // most of the size win for a fraction of the default level's time

export function send(res, status, type, body) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(body)
}

// A JSON body ready to send: its text, ETag, and gzip copy (made on first use, off the main thread: a big body
// takes ~100 ms to compress).
// The text is turned into bytes once, for the hash, the gzip copy and the reply.
function prepare(text) {
  const bytes = Buffer.from(text)
  return { bytes, etag: '"' + createHash('sha1').update(bytes).digest('base64url').slice(0, 22) + '"', gz: null }
}
const gzipOf = p => p.gz ??= new Promise((resolve, reject) => gzip(p.bytes, { level: GZIP_LEVEL }, (e, out) => e ? reject(e) : resolve(out)))

// JSON with an ETag, revalidated on every use ("no-cache"): a browser asking again with If-None-Match gets
// 304 and reuses its copy, which fetch() returns as a normal 200. Large bodies go gzipped when accepted.
function sendPrepared(res, p) {
  const req = res.req
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-cache', etag: p.etag, vary: 'accept-encoding' }
  if (req?.headers['if-none-match'] === p.etag) {
    res.writeHead(304, headers)
    return res.end()
  }
  if (p.bytes.length >= GZIP_MIN_BYTES && /\bgzip\b/.test(req?.headers['accept-encoding'] ?? '')) {
    return gzipOf(p).then(gz => {
      res.writeHead(200, { ...headers, 'content-encoding': 'gzip' })
      res.end(gz)
    }, () => {
      p.gz = null
      res.writeHead(200, headers)
      res.end(p.bytes)
    })
  }
  res.writeHead(200, headers)
  res.end(p.bytes)
}

// Cached results (the same object until their data changes) are serialised, hashed and gzipped once.
const prepared = new WeakMap()
function preparedFor(value) {
  if (value === null || typeof value !== 'object') return prepare(JSON.stringify(value))
  let p = prepared.get(value)
  if (!p) prepared.set(value, p = prepare(JSON.stringify(value)))
  return p
}

// `value` must not change after it is sent (it may be reused by identity).
export const sendJson = (res, value) => sendPrepared(res, preparedFor(value))

// A list whose items are reused from one answer to the next (earlier agents: megabytes for 30 days). Each item's
// JSON is kept, so a list with one changed item costs one item's JSON. The text is what JSON.stringify(list) gives.
// Items must not change once sent.
const itemJson = new WeakMap()
function listText(list) {
  return '[' + list.map(x => {
    if (x === null || typeof x !== 'object') return JSON.stringify(x) ?? 'null'
    let t = itemJson.get(x)
    if (t === undefined) itemJson.set(x, t = JSON.stringify(x))
    return t
  }).join(',') + ']'
}
export function sendJsonListOr(res, fallback, fn) {
  let p
  try {
    const list = fn()
    p = prepared.get(list)
    if (!p) prepared.set(list, p = prepare(listText(list)))
  } catch { p = prepare(fallback) }
  sendPrepared(res, p)
}

// Runs `fn`; on any error sends `fallback` (already JSON text) instead.
export function sendJsonOr(res, fallback, fn) {
  let p
  try { p = preparedFor(fn()) } catch { p = prepare(fallback) }
  sendPrepared(res, p)
}

// A JSON store in the live folder, sent as it is ("{}" if missing). Re-read only when the file changed.
const stores = new Map() // name -> { mtimeMs, size, p }
export function sendStore(res, name) {
  let p
  try {
    const path = livePath(name)
    const st = statSync(path)
    const hit = stores.get(name)
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) p = hit.p
    else stores.set(name, { mtimeMs: st.mtimeMs, size: st.size, p: p = prepare(readFileSync(path, 'utf8')) })
  } catch { p = prepare('{}') }
  sendPrepared(res, p)
}

// The request body parsed as JSON (null when empty). Rejects with { status } when too large or not JSON.
export function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > maxBytes) { req.pause(); reject({ status: 413 }); return } // the caller replies, then closes
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve(null)
      try { resolve(JSON.parse(text)) } catch { reject({ status: 400 }) }
    })
    req.on('error', () => reject({ status: 400 }))
  })
}
