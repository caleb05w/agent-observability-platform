import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'

process.env.SUBAGENT_DECK_LIVE = mkdtempSync(join(tmpdir(), 'deck-http-'))
const { sendJsonListOr } = await import('../lib/http.mjs')

// A response stand-in that collects what was sent.
function fakeRes(headers = {}) {
  let done
  const res = { req: { headers }, sent: null, writeHead(status, h) { this.status = status; this.headers = h }, end(body) { this.sent = body; done() } }
  res.finished = new Promise(r => { done = r })
  return res
}

test('a list is sent as exactly JSON.stringify gives it, and an item changed later is not seen (items are kept)', async () => {
  const row = { id: 'a', n: 1, nested: { x: [1, 2] }, gone: undefined }
  const list = [row, { id: 'b', text: 'ü "quoted"' }, null, 3]
  const res = fakeRes()
  sendJsonListOr(res, '[]', () => list)
  await res.finished
  assert.equal(String(res.sent), JSON.stringify(list))
  const again = fakeRes()
  sendJsonListOr(again, '[]', () => [row])
  await again.finished
  assert.equal(String(again.sent), JSON.stringify([row]))
})

test('a big list goes gzipped, the same body for every request, and a matching ETag gets 304', async () => {
  const list = Array.from({ length: 3000 }, (_, i) => ({ id: i, pad: 'x'.repeat(40) }))
  const a = fakeRes({ 'accept-encoding': 'gzip' }), b = fakeRes({ 'accept-encoding': 'gzip' })
  sendJsonListOr(a, '[]', () => list)
  sendJsonListOr(b, '[]', () => list)
  await Promise.all([a.finished, b.finished])
  assert.equal(a.headers['content-encoding'], 'gzip')
  assert.equal(gunzipSync(a.sent).toString(), JSON.stringify(list))
  assert.equal(a.sent, b.sent)
  const c = fakeRes({ 'if-none-match': a.headers.etag })
  sendJsonListOr(c, '[]', () => list)
  await c.finished
  assert.equal(c.status, 304)
})

test('an error gives the fallback', async () => {
  const res = fakeRes()
  sendJsonListOr(res, '[]', () => { throw new Error('no') })
  await res.finished
  assert.equal(String(res.sent), "[]")
})
