import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// A fake home with one session and one subagent transcript.
const home = mkdtempSync(join(tmpdir(), 'deck-incremental-'))
process.env.HOME = home
process.env.SUBAGENT_DECK_LIVE = join(home, 'live')
mkdirSync(join(home, 'live', 'sessions'), { recursive: true })
const dir = join(home, '.claude', 'projects', '-Users-me-app')
const sid = '11111111-2222-3333-4444-555555555555'
mkdirSync(join(dir, sid, 'subagents'), { recursive: true })
const main = join(dir, `${sid}.jsonl`)
const sub = join(dir, sid, 'subagents', 'agent-a1.jsonl')

const { forEachLineAsync, incrementalReader, readReplies } = await import('../lib/transcripts.mjs')
const { readHistoryAsync, readTrace, sessionHistory } = await import('../lib/history.mjs')
const { displayTitle } = await import('../lib/titles.mjs')
const { flushIndex, INDEX_DIR } = await import('../lib/transcript-index.mjs')

const iso = at => new Date(at).toISOString()
const user = (text, at) => JSON.stringify({ type: 'user', timestamp: iso(at), message: { content: text } })
const reply = (id, at, blocks = [{ type: 'text', text: 'ok' }]) =>
  JSON.stringify({ type: 'assistant', timestamp: iso(at), message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 }, content: blocks } })
const tool = (id, toolId, at) => reply(id, at, [{ type: 'tool_use', id: toolId, name: 'Bash', input: {} }])
const result = (toolId, at) => JSON.stringify({ type: 'user', timestamp: iso(at), message: { content: [{ type: 'tool_result', tool_use_id: toolId }] } })

test('a reader reads only the bytes added since, holds a half-written line back, and starts over when the file shrinks', async () => {
  const path = join(home, 'lines.jsonl')
  writeFileSync(path, '{"n":1}\n{"n":2}\n{"n":')
  const seen = []
  const r = incrementalReader(() => [], (list, line) => { list.push(line); seen.push(line) })
  assert.deepEqual(r.read(path), ['{"n":1}', '{"n":2}'])
  assert.deepEqual(r.read(path), ['{"n":1}', '{"n":2}'], 'an unchanged file is not read again')
  appendFileSync(path, '3}\n{"n":4}\n')
  assert.deepEqual(await r.readAsync(path), ['{"n":1}', '{"n":2}', '{"n":3}', '{"n":4}'])
  assert.equal(seen.length, 4, 'each line folded once')
  writeFileSync(path, '{"n":9}\n')
  assert.deepEqual(r.read(path), ['{"n":9}'])
})

test('while an async read is under way, a sync read gives what it has without folding any line twice', async () => {
  const path = join(home, 'big.jsonl')
  writeFileSync(path, Array.from({ length: 50_000 }, (_, i) => JSON.stringify({ i, pad: 'x'.repeat(40) })).join('\n') + '\n')
  const r = incrementalReader(() => ({ n: 0 }), d => { d.n++ })
  const pending = r.readAsync(path)
  assert.ok(r.entry(path).busy)
  r.read(path)
  await pending
  assert.equal(r.read(path).n, 50_000)
})

test('the async line reader gives the same lines and end offset as the sync one', async () => {
  const path = join(home, 'same.jsonl')
  writeFileSync(path, 'é{"a":1}\n\n{"b":"ü"}\n{"c":')
  const lines = []
  const end = await forEachLineAsync(path, l => lines.push(l))
  assert.deepEqual(lines, ['é{"a":1}', '', '{"b":"ü"}'])
  assert.equal(end, Buffer.byteLength('é{"a":1}\n\n{"b":"ü"}\n'))
})

test('a growing subagent transcript: its row read in steps equals one read of the whole file', async () => {
  writeFileSync(main, user('Build the thing', 1000) + '\n')
  writeFileSync(sub, [user('Check the page', 1000), tool('m1', 't1', 2000)].join('\n') + '\n')
  const first = sessionHistory(sid)
  assert.equal(first[0].segments.length, 1)
  assert.equal(sessionHistory(sid), first, 'nothing changed: the same array')
  appendFileSync(sub, [result('t1', 4000), tool('m2', 't2', 9000), result('t2', 9500), reply('m3', 12000, [{ type: 'text', text: 'All done' }])].join('\n') + '\n')
  await readHistoryAsync(sid)
  const [row] = sessionHistory(sid)
  const whole = readTrace(sub)
  assert.deepEqual({ brief: row.brief, result: row.result, segments: row.segments, errors: row.errors }, whole)
  assert.equal(row.result, 'All done')
  assert.equal(row.tokens, 3 * 15)
  assert.equal(row.startedAt, 2000)
  assert.equal(row.endedAt, 12000)
  assert.equal(readReplies(sub).size, 3)
})

test('after a restart, rows and titles come from the index on disk without reading the transcripts', () => {
  assert.equal(displayTitle(sid), 'Build the thing')
  const before = sessionHistory(sid)
  flushIndex({ all: true })
  assert.ok(existsSync(join(INDEX_DIR, `${sid}.json`)))
  const saved = JSON.parse(readFileSync(join(INDEX_DIR, `${sid}.json`), 'utf8'))
  assert.equal(saved.v, 1)
  // A new server process with the transcripts unreadable: it can only answer from the index.
  chmodSync(sub, 0o000)
  chmodSync(main, 0o000)
  try {
    const script = `
      const { sessionHistory } = await import(${JSON.stringify(new URL('../lib/history.mjs', import.meta.url).href)})
      const { displayTitle } = await import(${JSON.stringify(new URL('../lib/titles.mjs', import.meta.url).href)})
      console.log(JSON.stringify({ rows: sessionHistory(${JSON.stringify(sid)}), title: displayTitle(${JSON.stringify(sid)}) }))`
    const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: process.env }).toString())
    assert.deepEqual(out.rows, JSON.parse(JSON.stringify(before)))
    assert.equal(out.title, 'Build the thing')
  } finally {
    chmodSync(sub, 0o644)
    chmodSync(main, 0o644)
  }
})
