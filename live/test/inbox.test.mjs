import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// A live folder with one open session ("open") and one closed one ("closed", its file a minute old).
const live = mkdtempSync(join(tmpdir(), 'deck-inbox-'))
process.env.SUBAGENT_DECK_LIVE = live
process.env.HOME = live
mkdirSync(join(live, 'sessions'), { recursive: true })
const session = (id, ageMs = 0) => {
  const path = join(live, 'sessions', `${id}.json`)
  writeFileSync(path, JSON.stringify({ sessionId: id, project: 'app', runs: [] }))
  const t = new Date(Date.now() - ageMs)
  return import('node:fs').then(fs => fs.utimesSync(path, t, t))
}
await session('open')
await session('closed', 60_000)
const { compactInbox, compactLines, handleAction, INBOX_MAX_BYTES } = await import('../lib/inbox.mjs')
const inbox = join(live, 'inbox.jsonl')
const lines = () => existsSync(inbox) ? readFileSync(inbox, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
const reset = () => writeFileSync(inbox, '')

const DAY = 864e5
const title = (sessionId, ...keys) => JSON.stringify({ sessionId, kind: 'title', items: keys.map(key => ({ key, label: key, brief: '' })) })
const grade = (sessionId, id, endedAt = Date.now()) => JSON.stringify({ sessionId, kind: 'grade', grade: { id, result: 'r', endedAt } })

test('compaction keeps one request per agent, drops answered and old ones, and readdresses closed sessions', () => {
  const out = compactLines([
    title('gone', 'a', 'b'),
    title('open', 'a', 'c'),
    grade('closed', 'g1'),
    grade('closed', 'g1'),
    grade('open', 'g-old', Date.now() - 2 * DAY),
    grade('open', 'g-answered'),
    JSON.stringify({ sessionId: 'open', kind: 'done', items: [{ id: 'd1', result: 'x' }] }),
    'not json',
  ], { openIds: ['open'], answered: (kind, x) => kind === 'grade' && x.id === 'g-answered' }).map(l => JSON.parse(l))
  const titles = out.filter(a => a.kind === 'title')
  assert.deepEqual(titles.flatMap(a => a.items.map(x => x.key)).sort(), ['a', 'b', 'c'])
  assert.ok(titles.every(a => a.sessionId === 'open'))
  assert.deepEqual(out.filter(a => a.kind === 'grade').map(a => [a.sessionId, a.grade.id]), [['open', 'g1']])
  assert.deepEqual(out.filter(a => a.kind === 'done').map(a => a.items.map(x => x.id)), [['d1']])
})

test('compaction keeps presses in order while their session exists; repeated saves count once, toggles never merge', () => {
  const press = (sessionId, kind, extra) => JSON.stringify({ sessionId, kind, ...extra })
  const out = compactLines([
    press('open', 'toggle', { name: 'x' }),
    press('open', 'save', { id: 'r1' }),
    press('open', 'toggle', { name: 'x' }),
    press('open', 'save', { id: 'r1' }),
    press('deleted', 'save', { id: 'r2' }),
  ], { openIds: ['open'], hasSession: id => id !== 'deleted' }).map(l => JSON.parse(l))
  assert.deepEqual(out.map(a => [a.kind, a.name ?? a.id]), [['toggle', 'x'], ['save', 'r1'], ['toggle', 'x']])
})

test('compaction batches at most 60 items a line and keeps the inbox under its size limit', () => {
  const keys = Array.from({ length: 130 }, (_, i) => `k${i}`)
  const out = compactLines([title('open', ...keys)], { openIds: ['open'] }).map(l => JSON.parse(l))
  assert.deepEqual(out.map(a => a.items.length), [60, 60, 10])
  const big = 'x'.repeat(100_000)
  const many = Array.from({ length: 40 }, (_, i) => JSON.stringify({ sessionId: 'open', kind: 'done', items: [{ id: `d${i}`, result: big }] }))
  const capped = compactLines(many, { openIds: ['open'] })
  assert.ok(capped.reduce((n, l) => n + l.length + 1, 0) <= INBOX_MAX_BYTES)
  assert.ok(capped.length > 0)
  assert.equal(JSON.parse(capped.at(-1)).items.at(-1).id, 'd39', 'the newest requests stay')
})

test('compactInbox rewrites the file in place of the old one, and an unchanged inbox is left alone', () => {
  writeFileSync(join(live, 'titles.json'), JSON.stringify({ done1: 'Done' }))
  writeFileSync(inbox, [title('closed', 'done1', 'new1'), title('closed', 'new1'), title('open', 'new2')].join('\n') + '\n')
  const r = compactInbox()
  assert.ok(r.after < r.before)
  const now = lines()
  assert.deepEqual(now.flatMap(a => a.items.map(x => x.key)).sort(), ['new1', 'new2'])
  assert.ok(now.every(a => a.sessionId === 'open'))
  assert.ok(!existsSync(join(live, 'inbox.server.claimed')))
  assert.equal(compactInbox(), null)
})

test('a compaction interrupted after moving the inbox aside is finished next time', () => {
  reset()
  writeFileSync(join(live, 'inbox.server.claimed'), title('open', 'left1') + '\n')
  writeFileSync(inbox, title('open', 'later') + '\n')
  compactInbox()
  assert.ok(!existsSync(join(live, 'inbox.server.claimed')))
  // The leftover's lines are back; the newer inbox is compacted on the next run.
  compactInbox({ force: true })
  assert.deepEqual(lines().flatMap(a => a.items.map(x => x.key)).sort(), ['later', 'left1'])
})

test('a request is not queued again while it waits, or once it is answered', () => {
  reset()
  writeFileSync(join(live, 'grades.json'), JSON.stringify({ graded: { grade: 'good' } }))
  const ask = () => {
    handleAction({ sessionId: 'open', kind: 'title', items: [{ key: 't1', label: 'One' }] })
    handleAction({ sessionId: 'open', kind: 'grades', items: [{ id: 'g1', result: 'r' }, { id: 'graded', result: 'r' }] })
    handleAction({ sessionId: 'open', kind: 'done', items: [{ id: 'd1', result: 'did it' }] })
  }
  ask()
  const size = statSync(inbox).size
  ask() // the page asking again after a reload
  assert.equal(statSync(inbox).size, size)
  assert.deepEqual(lines().map(a => a.kind).sort(), ['done', 'grade', 'title'])
  // Once the mod took its lines, the same request can be queued again (it may not have been answered).
  reset()
  ask()
  assert.equal(lines().length, 3)
})

test('presses are always queued, even the same one twice', () => {
  reset()
  handleAction({ sessionId: 'open', kind: 'toggle', name: 'x' })
  handleAction({ sessionId: 'open', kind: 'toggle', name: 'x' })
  assert.equal(lines().length, 2)
})
