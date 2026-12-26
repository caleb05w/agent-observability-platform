// What was read from each session's transcripts (its title, its subagents' history rows), kept on disk per session
// as live/transcript-index/<session>.json, so a restart doesn't read 30 days of transcripts again (~15 s of work).
// A session's file is loaded on first use. A changed one is written at most every SAVE_GAP_MS (a working session
// changes all the time), and every changed one on exit (flushIndex). A file left unused for KEEP_MS is deleted.
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { isId, livePath } from './paths.mjs'
import { DAY, MINUTE } from './time.mjs'

const VERSION = 1
const SAVE_GAP_MS = 10 * MINUTE
const FLUSH_EVERY_MS = MINUTE
const KEEP_MS = 32 * DAY // a little past the longest timeframe (30 days)
export const INDEX_DIR = livePath('transcript-index')

// A transcript's session: the folder a subagent's transcript sits in, else the main transcript's name.
export function sessionOfTranscript(path) {
  const parts = String(path).split('/')
  const i = parts.indexOf('subagents')
  return i > 0 ? parts[i - 1] : basename(path, '.jsonl')
}

const sessions = new Map() // sessionId -> { data: { [section]: { [path]: value } }, dirty, savedAt }
const fileOf = id => join(INDEX_DIR, `${id}.json`)
function sessionFor(path) {
  const id = sessionOfTranscript(path)
  if (!isId(id)) return null
  let s = sessions.get(id)
  if (!s) {
    let data = {}
    try {
      const disk = JSON.parse(readFileSync(fileOf(id), 'utf8'))
      if (disk?.v === VERSION) data = disk.data ?? {}
    } catch {}
    sessions.set(id, s = { data, dirty: false, savedAt: 0 })
  }
  return s
}

// The value kept for a transcript under `section`, or undefined. Values are plain JSON and must not be changed.
export const indexGet = (section, path) => sessionFor(path)?.data[section]?.[path]

export function indexSet(section, path, value) {
  const s = sessionFor(path)
  if (!s) return
  ;(s.data[section] ??= {})[path] = value
  s.dirty = true
}

// Writes the sessions changed since their last write (all of them with { all: true }, as on exit).
export function flushIndex({ all = false } = {}) {
  const now = Date.now()
  for (const [id, s] of sessions) {
    if (!s.dirty || (!all && now - s.savedAt < SAVE_GAP_MS)) continue
    try {
      mkdirSync(INDEX_DIR, { recursive: true })
      const tmp = fileOf(id) + '.tmp'
      writeFileSync(tmp, JSON.stringify({ v: VERSION, data: s.data }))
      renameSync(tmp, fileOf(id))
      s.dirty = false
      s.savedAt = now
    } catch {}
  }
}

// Deletes index files not written for KEEP_MS (their transcripts are past every timeframe).
export function pruneIndex(now = Date.now()) {
  let names = []
  try { names = readdirSync(INDEX_DIR) } catch { return }
  for (const n of names) {
    const path = join(INDEX_DIR, n)
    try {
      if (now - statSync(path).mtimeMs < KEEP_MS) continue
      unlinkSync(path)
      const id = n.replace(/\.json(\.tmp)?$/, '')
      if (!sessions.get(id)?.dirty) sessions.delete(id)
    } catch {}
  }
}

setInterval(flushIndex, FLUSH_EVERY_MS).unref()
