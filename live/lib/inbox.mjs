// Presses on the page reach the mod as lines in inbox.jsonl, each addressed to one session; that session's mod
// reads and acts on them. Work any session can do (titles, grades, done-lists) goes to an open one.
//
// The mod reads the whole inbox at once and can't read a file over 4 MiB, so the inbox must stay small:
// - a request is not queued again while the same one is waiting, or once its answer is in the store;
// - compactInbox() rewrites it now and then: answered and repeated requests go, requests for a closed session
//   go to an open one, and presses for a session whose file is gone (a week idle) are dropped.
import { appendFileSync, existsSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { INBOX_PATH, livePath, sessionPath } from './paths.mjs'
import { openSessions } from './sessions.mjs'
import { DAY } from './time.mjs'

const MAX_ITEMS = 60
const LABEL_CHARS = 200
const TITLE_BRIEF_CHARS = 600
const DONE_BRIEF_CHARS = 2500
const DONE_RESULT_CHARS = 3500
// Well under the mod's 4 MiB read limit. Past it, compaction drops the oldest title/grade/done requests: the page
// asks again for every agent still missing one on its next load.
export const INBOX_MAX_BYTES = 2 << 20
// The page asks for grades of agents that finished within a day only (isRecent in web/src/lib/agents.ts).
const GRADE_KEEP_MS = DAY
const SERVER_CLAIM = 'inbox.server.claimed'

// Work any session can do, its store, and the key of one item (the store's key once answered).
const SHARED = {
  title: { store: 'titles.json', items: a => a.items, key: x => x?.key },
  done: { store: 'done.json', items: a => a.items, key: x => x?.id },
  grade: { store: 'grades.json', items: a => [a.grade], key: g => g?.id },
}
const keyOf = (kind, item) => {
  const k = SHARED[kind].key(item)
  return k == null || k === '' ? null : `${kind}:${k}`
}

// The stores' keys, re-read only when a store file changed.
const storeKeys = new Map() // file -> { sig, keys }
function inStore(kind, item) {
  const file = SHARED[kind].store
  let sig = 'missing'
  try { const st = statSync(livePath(file)); sig = `${st.mtimeMs}:${st.size}` } catch {}
  let hit = storeKeys.get(file)
  if (!hit || hit.sig !== sig) {
    let keys = new Set()
    try { keys = new Set(Object.keys(JSON.parse(readFileSync(livePath(file), 'utf8')) ?? {})) } catch {}
    storeKeys.set(file, hit = { sig, keys })
  }
  return hit.keys.has(String(SHARED[kind].key(item)))
}

// Keys of the requests now waiting in the inbox. Re-read only when the file changed (the mod drains it).
let pending = { sig: '', keys: new Set() }
const inboxSig = () => { try { const st = statSync(INBOX_PATH); return `${st.mtimeMs}:${st.size}` } catch { return 'missing' } }
function pendingKeys() {
  const sig = inboxSig()
  if (sig === pending.sig) return pending.keys
  const keys = new Set()
  let text = ''
  try { text = readFileSync(INBOX_PATH, 'utf8') } catch {}
  for (const line of text.split('\n')) {
    const a = parse(line)
    if (!a || !SHARED[a.kind]) continue
    for (const item of SHARED[a.kind].items(a) ?? []) { const k = keyOf(a.kind, item); if (k) keys.add(k) }
  }
  pending = { sig, keys }
  return keys
}
const parse = line => { if (!line) return null; try { const a = JSON.parse(line); return a && typeof a === 'object' ? a : null } catch { return null } }

export const appendInbox = (...messages) => {
  if (!messages.length) return
  const keys = pendingKeys()
  appendFileSync(INBOX_PATH, messages.map(m => JSON.stringify(m) + '\n').join(''))
  for (const m of messages) if (SHARED[m.kind]) for (const item of SHARED[m.kind].items(m) ?? []) { const k = keyOf(m.kind, item); if (k) keys.add(k) }
  pending.sig = inboxSig()
}

// Items not answered yet and not already waiting (repeats within `items` count once).
function newItems(kind, items) {
  const waiting = pendingKeys(), seen = new Set()
  return items.filter(x => {
    const k = keyOf(kind, x)
    if (!k || waiting.has(k) || seen.has(k) || inStore(kind, x)) return false
    seen.add(k)
    return true
  })
}

// The open session addressed, else the newest open one.
const openTarget = id => {
  const open = openSessions()
  return open.find(s => s.id === id) ?? open[0]
}

// One press from POST /api/action.
export function handleAction(a) {
  if (typeof a.sessionId === 'string' && (a.kind === 'save' || a.kind === 'toggle')) appendInbox(a)
  if (typeof a.sessionId === 'string' && a.kind === 'grade') {
    // A grade addressed to "all" or to a closed session goes to the newest open one, so it is not left unread.
    a.sessionId = openTarget(a.sessionId)?.id
    if (a.sessionId && newItems('grade', [a.grade]).length) appendInbox(a)
  }
  // Titles can be for any session (closed ones too).
  if (a.kind === 'title' && Array.isArray(a.items) && a.items.length) {
    const target = openSessions()[0]
    const items = newItems('title', a.items.slice(0, MAX_ITEMS)
      .map(x => ({ key: String(x?.key ?? ''), label: String(x?.label ?? '').slice(0, LABEL_CHARS), brief: String(x?.brief ?? '').slice(0, TITLE_BRIEF_CHARS) }))
      .filter(x => x.key))
    if (target && items.length) appendInbox({ sessionId: target.id, kind: 'title', items })
  }
  // A batch of grades: one line each (the mod reads them one by one).
  if (a.kind === 'grades' && Array.isArray(a.items) && a.items.length) {
    const target = openTarget(a.sessionId)
    if (target) appendInbox(...newItems('grade', a.items.slice(0, MAX_ITEMS)).map(g => ({ sessionId: target.id, kind: 'grade', grade: g })))
  }
  // Done-lists can be for any agent (earlier ones too).
  if (a.kind === 'done') {
    const raw = Array.isArray(a.items) ? a.items : [a]
    const items = newItems('done', raw.slice(0, MAX_ITEMS)
      .map(x => ({ id: String(x?.id ?? ''), label: String(x?.label ?? '').slice(0, LABEL_CHARS), brief: String(x?.brief ?? '').slice(0, DONE_BRIEF_CHARS), result: String(x?.result ?? '').slice(0, DONE_RESULT_CHARS) }))
      .filter(x => x.id && x.result.trim()))
    const target = openTarget(a.sessionId)
    if (target && items.length) appendInbox({ sessionId: target.id, kind: 'done', items })
  }
}

// The inbox's lines, compacted (exported for tests). `openIds`: open sessions, newest first.
// - title/done/grade: one request per key, the last one queued; answered ones dropped, and grades of agents that
//   finished over a day ago (the page no longer asks for those); addressed to its session if
//   that is open, else to the newest open one (a closed session never reads its lines). Batched as handleAction does.
// - other presses (save, toggle…) stay as they are, in order, while their session's file exists; a repeated
//   "save" line counts once (saving twice is the same), toggles all stay (two cancel out).
// - lines that are not JSON are dropped (the mod skips them too).
export function compactLines(lines, { openIds = [], hasSession = () => true, answered = () => false, now = Date.now() } = {}) {
  const stale = (kind, item) => kind === 'grade' && now - (Number(item?.endedAt) || Number(item?.startedAt) || now) > GRADE_KEEP_MS
  const open = new Set(openIds)
  const shared = new Map() // key -> { kind, item, sessionId }
  const kept = [], saves = new Set()
  for (const line of lines) {
    const a = parse(line)
    if (!a) continue
    if (SHARED[a.kind]) {
      for (const item of SHARED[a.kind].items(a) ?? []) {
        const k = keyOf(a.kind, item)
        if (!k || answered(a.kind, item) || stale(a.kind, item)) continue
        shared.delete(k) // the last one queued wins, in its place
        shared.set(k, { kind: a.kind, item, sessionId: a.sessionId })
      }
      continue
    }
    if (typeof a.sessionId !== 'string' || !hasSession(a.sessionId)) continue
    if (a.kind === 'save') { if (saves.has(line)) continue; saves.add(line) }
    kept.push(line)
  }
  const target = id => open.has(id) ? id : openIds[0] ?? id
  const batches = new Map() // "kind|session" -> items
  const out = [...kept]
  for (const { kind, item, sessionId } of newestWithin(shared, INBOX_MAX_BYTES - bytesOf(kept))) {
    const to = target(sessionId)
    if (kind === 'grade') { out.push(JSON.stringify({ sessionId: to, kind, grade: item })); continue }
    const key = `${kind}|${to}`
    const b = batches.get(key) ?? batches.set(key, []).get(key)
    b.push(item)
    if (b.length === MAX_ITEMS) { out.push(JSON.stringify({ sessionId: to, kind, items: b })); batches.set(key, []) }
  }
  for (const [key, items] of batches) {
    if (!items.length) continue
    const [kind, sessionId] = key.split('|')
    out.push(JSON.stringify({ sessionId, kind, items }))
  }
  return out
}

const bytesOf = lines => lines.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0)
const LINE_OVERHEAD_BYTES = 120 // a line's sessionId and kind, shared by a batch's items
// The newest shared requests that fit in `budget` bytes, oldest first (the inbox stays under INBOX_MAX_BYTES).
function newestWithin(shared, budget) {
  const all = [...shared.values()], keep = []
  for (let i = all.length - 1; i >= 0; i--) {
    budget -= Buffer.byteLength(JSON.stringify(all[i].item)) + LINE_OVERHEAD_BYTES
    if (budget < 0) break
    keep.push(all[i])
  }
  return keep.reverse()
}

// Rewrites the inbox compacted, the same way a session's mod takes its lines: the file is moved aside (an atomic
// move: an append after it starts a fresh inbox.jsonl, and a mod moving it at the same time gets it or doesn't),
// read, and its compacted lines appended back. A move left by an interrupted run is finished first.
// Returns { before, after } bytes, or null when there was nothing to do.
let compactedSig = ''
export function compactInbox({ force = false } = {}) {
  const claim = livePath(SERVER_CLAIM)
  const leftover = existsSync(claim)
  if (!leftover) {
    const sig = inboxSig()
    if (sig === 'missing' || (!force && sig === compactedSig)) return null
    try { renameSync(INBOX_PATH, claim) } catch { return null } // a mod took it first
  }
  const text = readFileSync(claim, 'utf8')
  const lines = text.split('\n').filter(Boolean)
  const kept = compactLines(lines, {
    openIds: openSessions().map(s => s.id),
    hasSession: id => existsSync(sessionPath(id)),
    answered: inStore,
  })
  if (kept.length) appendFileSync(INBOX_PATH, kept.join('\n') + '\n')
  unlinkSync(claim)
  compactedSig = inboxSig()
  pending.sig = '' // re-read on next use
  return { before: Buffer.byteLength(text), after: kept.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0) }
}
