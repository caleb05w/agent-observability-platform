// Orca workers dispatched as "Read and follow <prompt file> …" get that pointer as their title. The real task is in
// the file (shared by several workers) and in the rest of the dispatch text (what this worker does). Build a helper
// title from both, "Action: a few words" like Claude helpers' titles, so the row reads and gets its role badge.
// Read-only; the title is kept once made, since the prompt file may be gone later.
import { readFileSync } from 'node:fs'

const POINTER = /^\s*read and follow\s+(\S+)/i
const MAX_WORDS = 4
const MAX_CHARS = 48
// Action words helper titles use (hooks/titles.ts), and plain verbs that clearly mean one of them.
const VERBS = {
  build: 'Build', make: 'Build', create: 'Build', implement: 'Build', add: 'Build',
  design: 'Design', draw: 'Design', redesign: 'Design',
  fix: 'Fix', repair: 'Fix',
  check: 'Check', verify: 'Check', audit: 'Check', qa: 'Check', test: 'Check',
  review: 'Review', research: 'Research', investigate: 'Research',
  plan: 'Plan', write: 'Write', sort: 'Sort', grade: 'Grade', cleanup: 'Cleanup', 'clean up': 'Cleanup',
}
const VERB_AT_START = new RegExp(`^(${Object.keys(VERBS).sort((a, b) => b.length - a.length).join('|')})\\b`, 'i')

const cache = new Map() // dispatch id -> title (or null: not a pointer / nothing usable)

const plain = s => String(s ?? '').replace(/\*\*|__|`|#+\s*/g, '').replace(/\s+/g, ' ').trim()
const words = (s, n = MAX_WORDS) => plain(s).replace(/[.:;,]+$/, '').split(' ').slice(0, n).join(' ').replace(/[.:;,]+$/, '')

// The file's statement of the job: a "Job:" / "Task:" heading or line, else its first heading, else its first sentence.
function jobOf(text) {
  const lines = String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const tagged = lines.map(l => /^(?:#+\s*)?(?:\*\*)?(?:job|task)(?:\*\*)?\s*:\s*(.+)$/i.exec(l)?.[1]).find(Boolean)
  if (tagged) return plain(tagged)
  const heading = lines.find(l => /^#{1,3}\s+\S/.test(l))
  if (heading) return plain(heading).split(/:\s/)[0]
  return plain(lines.find(l => !/^[-*>]/.test(l)) ?? '').split(/(?<=[.!?])\s/)[0]
}

// What this worker does, from the dispatch text after the pointer: "YOUR ROW: STAGE 3 · REVIEWER: …" → "Stage 3 · reviewer",
// "YOUR PAGES (…): p-F-3 "(James) grading artifacts tab", …" → "grading artifacts tab".
function partOf(rest) {
  const m = /\byour\s+[a-z]+(?:\s*\([^)]*\))?\s*:\s*([^\n]+)/i.exec(rest)
  if (!m) return ''
  const quoted = /"([^"]+)"/.exec(m[1])?.[1]
  const part = (quoted ?? m[1].split(/:\s/)[0]).replace(/\((?:[^)]*)\)\s*/g, '').replace(/\[[^\]]*\]\s*/g, '')
  const out = words(part)
  return out === out.toUpperCase() ? out.charAt(0) + out.slice(1).toLowerCase() : out
}

function verbOf(...texts) {
  for (const t of texts) {
    const m = VERB_AT_START.exec(plain(t))
    if (m) return { verb: VERBS[m[1].toLowerCase()], rest: plain(t).slice(m[0].length).trim() }
  }
  return null
}

// A title for a worker whose dispatch text is a prompt-file pointer, or null (not a pointer, or nothing to go on).
export function promptTitle(dispatchId, spec, read = path => readFileSync(path, 'utf8')) {
  if (cache.has(dispatchId)) return cache.get(dispatchId)
  const m = POINTER.exec(String(spec ?? ''))
  if (!m) return null // not a pointer: nothing to cache
  let file = ''
  try { file = read(m[1].replace(/[.,;:)]+$/, '')) } catch {}
  const rest = String(spec).slice(m.index + m[0].length).replace(/^\s*exactly\b\.?/i, '')
  const job = file ? jobOf(file) : ''
  const part = partOf(rest)
  const v = verbOf(job, rest)
  let title = null
  if (v) title = `${v.verb}: ${part || words(v.rest) || words(job)}`
  else if (job || part) { const lead = words(job.split(/[,;(]/)[0], 3); title = [lead && lead.charAt(0).toUpperCase() + lead.slice(1), part].filter(Boolean).join(': ') }
  title = title ? title.replace(/:\s*$/, '').slice(0, MAX_CHARS) : null
  // Remember only titles made from the file (a missing file is retried next time, in case it appears).
  if (file || !title) cache.set(dispatchId, title)
  return title
}
