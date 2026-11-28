// A session's orchestration files (RULES-BOARD.md and AGENT-ROUTES.md in its project's root, next to AGENTS.md),
// read only and parsed leniently: orchestrators write them by hand and the format drifts. Re-read when they change.
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { mainTranscript } from './transcripts.mjs'

const BOARD = 'RULES-BOARD.md', ROUTES = 'AGENT-ROUTES.md', AGENTS = 'AGENTS.md'
const TAIL_BYTES = 256 << 10 // the session's working folder: the last "cwd" in this much of its transcript's end
const HEAD_BYTES = 256 << 10 // ...or, in a transcript with none there, its start
const CWD_CACHE_MS = 30_000
const MAX_TEXT = 400 // a rule or cell longer than this is cut

// ----- the working folder -----
const cwdCache = new Map() // sessionId -> { at, cwd }
function lastCwdIn(text) {
  let cwd = null
  for (const m of text.matchAll(/"cwd":"((?:[^"\\]|\\.)*)"/g)) { try { cwd = JSON.parse(`"${m[1]}"`) } catch {} }
  return cwd
}
function readSlice(path, from, len) {
  const fd = openSync(path, 'r')
  try { const buf = Buffer.alloc(len); return buf.toString('utf8', 0, readSync(fd, buf, 0, len, from)) } finally { closeSync(fd) }
}
export function sessionCwd(sessionId) {
  const hit = cwdCache.get(sessionId)
  if (hit && Date.now() - hit.at < CWD_CACHE_MS) return hit.cwd
  let cwd = null
  try {
    const path = mainTranscript(sessionId)
    if (path) {
      const size = statSync(path).size
      cwd = lastCwdIn(readSlice(path, Math.max(0, size - TAIL_BYTES), Math.min(size, TAIL_BYTES))) ?? lastCwdIn(readSlice(path, 0, Math.min(size, HEAD_BYTES)))
    }
  } catch {}
  cwdCache.set(sessionId, { at: Date.now(), cwd })
  return cwd
}

// The folder holding the files: the working folder if it has either, else the nearest folder above it (up to your
// home folder) that holds AGENTS.md, if that one has either.
export function orchestrationRoot(cwd) {
  if (!cwd) return null
  const has = d => existsSync(join(d, BOARD)) || existsSync(join(d, ROUTES))
  if (has(cwd)) return cwd
  const home = homedir()
  for (let d = cwd; ; d = dirname(d)) {
    if (existsSync(join(d, AGENTS))) return has(d) ? d : null
    if (d === home || dirname(d) === d) return null
  }
}

// ----- parsing -----
const clean = s => String(s ?? '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links -> their text
  .replace(/\*\*|__|`/g, '')
  .replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)
const isStruck = s => /^~~/.test(s.trim()) || /\breplaced by\b/i.test(s)
const sourceOf = s => {
  const m = /\bsource\b\W*(caleb|proposed)/i.exec(s) ?? /\b(CALEB|PROPOSED)\b/.exec(s)
  return m ? m[1].toLowerCase() : null
}
// The rule itself: the text before its first " · " / " — " field or "Scope:", without strike marks.
const ruleText = s => clean(s.replace(/~~/g, '').split(/\s+[·—|]\s+|\s+\bScope\b\s*:/i)[0])
const NONE = /^\(?\s*(none|nothing)( yet)?\s*\.?\)?$/i

// RULES-BOARD.md -> { order, entries: [{ n, text, source, struck }], counts, questions }.
// Entries are "**#N** rule" lines (with their detail lines under them), or, on a board with none of those,
// "N. rule" list items, "### N. rule" headings or "| N | rule | ... |" table rows. Sections about the order of
// truth, open questions, the gap rule, how to use the board or rejected ideas hold no entries.
const HASH = /^\*{0,2}#(\d+)\*{0,2}[.:)]?\s+(.*)$/
const LIST = /^(~~)?(\d+)[.)]\s+(.*)$/
const TABLE = /^\|\s*(?:~~)?#?(\d+)(?:~~)?\s*\|(.*)\|$/
const sectionOf = h => /order of truth|ladder|source of truth/i.test(h) ? 'order' : /question/i.test(h) ? 'questions'
  : /gap|how to|how this|format|legend|rejected|never reintroduce/i.test(h) ? 'skip' : 'rules'
const orderText = s => clean(s).replace(/^order of truth\W*/i, '').split(/\.\s/)[0].replace(/\.$/, '').trim()
export function parseBoard(md) {
  const lines = String(md).split(/\r?\n/)
  const hashStyle = lines.some(l => HASH.test(l.trim()))
  let order = null, section = 'rules', cur = null
  const entries = [], questions = []
  const flush = () => {
    if (!cur) return
    const head = cur.head.trim()
    entries.push({ n: cur.n, text: ruleText(head) || clean(cur.body), source: sourceOf(head + ' ' + cur.body), struck: isStruck(head) })
    cur = null
  }
  const start = (n, head, body = '') => { flush(); cur = { n, head, body } }
  for (const raw of lines) {
    const line = raw.trim()
    const inline = /^\W*order of truth\W*:\s*(.+)$/i.exec(line.replace(/\*\*/g, ''))
    if (!order && inline) { order = orderText(inline[1]); continue }
    const h = /^#{1,6}\s+(.*)$/.exec(line)
    if (h && !HASH.test(line)) {
      const numbered = /^(~~)?\s*#?(\d+)[.):]?\s+(.*)$/.exec(h[1])
      if (numbered && !hashStyle && section === 'rules') { start(+numbered[2], (numbered[1] ?? '') + numbered[3]); continue }
      flush()
      section = sectionOf(h[1])
      continue
    }
    if (section === 'order') { if (!order && line) order = orderText(line); continue }
    if (section === 'questions') {
      const q = /^(?:[-*+]\s+(?:\[[ x]\]\s+)?|\d+[.)]\s+)(.*)$/.exec(line)
      if (q && !NONE.test(clean(q[1]))) questions.push(clean(q[1]))
      continue
    }
    if (section === 'skip') { flush(); continue }
    let m
    if (hashStyle) {
      if ((m = HASH.exec(line))) { start(+m[1], m[2]); continue }
    } else if (!/^\s{2,}/.test(raw) && (m = LIST.exec(line))) { start(+m[2], (m[1] ?? '') + m[3]); continue }
    else if ((m = TABLE.exec(line))) { const cells = m[2].split('|'); start(+m[1], (line.includes('~~') ? '~~' : '') + cells[0], cells.slice(1).join(' · ')); continue }
    if (cur && line) cur.body += ' ' + line
    else if (cur && !line && cur.body && !hashStyle) flush()
  }
  flush()
  const live = entries.filter(e => !e.struck)
  const counts = { caleb: live.filter(e => e.source === 'caleb').length, proposed: live.filter(e => e.source === 'proposed').length, struck: entries.length - live.length }
  return { order, entries, counts, questions }
}

// AGENT-ROUTES.md -> [{ area, owns, notOwns, source, helper, status }] from its first table with an Area (or Lane) column.
export function parseRoutes(md) {
  const lines = String(md).split(/\r?\n/).map(l => l.trim())
  const cells = l => l.replace(/^\||\|$/g, '').split('|').map(c => c.trim())
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].startsWith('|') || !/^\|?\s*:?-{2,}/.test(lines[i + 1])) continue
    const head = cells(lines[i]).map(h => clean(h).toLowerCase())
    const col = (...re) => head.findIndex(h => re.some(r => r.test(h)))
    const area = col(/^area/, /^lane/, /^name/)
    if (area < 0) continue
    const notOwns = col(/not own/)
    const owns = head.findIndex((h, j) => j !== notOwns && /owns?/.test(h))
    const source = col(/source/), helper = col(/helper/, /^owner/, /agent/), status = col(/status/, /state/)
    const out = []
    for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) {
      const c = cells(lines[j]), at = k => k < 0 ? '' : clean(c[k])
      const helperText = at(helper)
      out.push({ area: at(area), owns: at(owns), notOwns: at(notOwns), source: at(source), helper: /^[—–-]*$/.test(helperText) ? '' : helperText, status: at(status) })
    }
    return out.filter(r => r.area)
  }
  return []
}

// ----- per session, re-read when a file changes -----
const fileCache = new Map() // path -> { mtimeMs, size, value }
function readParsed(path, parse) {
  let st
  try { st = statSync(path) } catch { return null }
  const hit = fileCache.get(path)
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value
  let value = null
  try { value = parse(readFileSync(path, 'utf8')) } catch {}
  fileCache.set(path, { mtimeMs: st.mtimeMs, size: st.size, value })
  return value
}

// { root, board, routes } for a folder, or null when it has neither file. With { board: false } only the routes
// are read (the page shows only those for now, board #16), and null when there is no routes file.
export function orchestrationAt(root, { board: withBoard = true } = {}) {
  if (!root) return null
  const board = withBoard ? readParsed(join(root, BOARD), parseBoard) : null
  const routes = readParsed(join(root, ROUTES), parseRoutes)
  if (!board && !routes) return null
  return { root, board, routes }
}
export const sessionOrchestration = (sessionId, opts) => orchestrationAt(orchestrationRoot(sessionCwd(sessionId)), opts)
