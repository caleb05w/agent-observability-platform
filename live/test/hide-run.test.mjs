import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// A fake home and live folder with one session: main, a finished helper, a helper stuck "thinking" and its own subagent.
const home = mkdtempSync(join(tmpdir(), 'deck-hide-run-'))
const live = join(home, 'live')
mkdirSync(join(live, 'sessions'), { recursive: true })
mkdirSync(join(home, '.claude', 'projects'), { recursive: true })
const sid = '11111111-2222-3333-4444-555555555555'
const t = Date.now() - 3600_000
const run = (id, now, extra = {}) => ({ id, label: id, now, startedAt: t, segments: [{ start: t, end: t + 1000 }], mcp: {}, usd: 1, tokens: 100, parentId: 'main', ...extra })
writeFileSync(join(live, 'sessions', `${sid}.json`), JSON.stringify({
  sessionId: sid, project: 'app', totalUsd: 5,
  runs: [run('main', 'done', { parentId: undefined }), run('done1', 'done'), run('stuck', 'thinking'), run('kid', 'done', { parentId: 'stuck' })],
}))

const server = fileURLToPath(new URL('../server.mjs', import.meta.url))
async function withServer(port, f) {
  const p = spawn(process.execPath, [server, '--port', String(port), '--live', live], { env: { ...process.env, HOME: home, SUBAGENT_DECK_LIVE: live }, stdio: ['ignore', 'pipe', 'pipe'] })
  try {
    await new Promise((ok, no) => { p.stdout.on('data', d => String(d).includes('subagent-deck on') && ok()); p.on('exit', no) })
    await f(`http://localhost:${port}`)
  } finally { p.kill() }
}
const post = (base, path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const ids = d => d.runs.map(r => r.id).sort()

test('hiding one helper run: gone from the rows with what it started, kept on disk, survives a restart, can be shown again', async () => {
  const port = 4700 + Math.floor(Math.random() * 80)
  await withServer(port, async base => {
    assert.deepEqual(ids(await (await fetch(`${base}/api/session?id=${sid}`)).json()), ['done1', 'kid', 'main', 'stuck'])
    const r = await post(base, '/api/hide', { id: sid, runId: 'stuck' })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { id: sid, runId: 'stuck', hidden: true })
    const d = await (await fetch(`${base}/api/session?id=${sid}`)).json()
    assert.deepEqual(ids(d), ['done1', 'main'])
    assert.deepEqual(d.removed, { runs: 2, usd: 2, tokens: 200 })
    assert.equal(d.totalUsd, 5) // the session's cost is unchanged
    const s = (await (await fetch(`${base}/api/sessions`)).json()).sessions.find(x => x.id === sid)
    assert.equal(s.working, 0) // the stuck helper no longer counts as working
    assert.equal(s.hidden, undefined) // the session itself stays shown
    assert.equal((await post(base, '/api/hide', { id: sid, runId: 'main' })).status, 400) // the main chat can't be removed
  })
  assert.ok(`${sid}:stuck` in JSON.parse(readFileSync(join(live, 'hidden.json'), 'utf8')))
  await withServer(port + 1, async base => {
    assert.deepEqual(ids(await (await fetch(`${base}/api/session?id=${sid}`)).json()), ['done1', 'main'])
    assert.equal((await post(base, '/api/hide', { id: sid, runId: 'stuck', unhide: true })).status, 200)
    assert.deepEqual(ids(await (await fetch(`${base}/api/session?id=${sid}`)).json()), ['done1', 'kid', 'main', 'stuck'])
  })
})
