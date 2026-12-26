// Reading Claude Code's transcript files (~/.claude/projects/<project>/<session>.jsonl,
// with subagents under <session>/subagents/agent-<id>.jsonl).
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { StringDecoder } from 'node:string_decoder'
import { basename, join } from 'node:path'
import { PROJECTS_DIR } from './paths.mjs'
import { yieldToEventLoop } from './time.mjs'

// Where a session's main transcript is. Found by scanning every project folder once, then remembered;
// a session not found yet is looked for again after MISS_RETRY_MS (its transcript may appear later).
const MISS_RETRY_MS = 10_000
const SUBAGENT_LIST_MS = 3_000 // subagent files are re-listed at most this often
const mainCache = new Map() // sessionId -> { path: string | null, at }
export function mainTranscript(sessionId) {
  const hit = mainCache.get(sessionId)
  if (hit?.path && existsSync(hit.path)) return hit.path
  if (hit && !hit.path && Date.now() - hit.at < MISS_RETRY_MS) return null
  let path = null
  try {
    for (const p of readdirSync(PROJECTS_DIR)) {
      const main = join(PROJECTS_DIR, p, `${sessionId}.jsonl`)
      if (existsSync(main)) { path = main; break }
    }
  } catch {}
  mainCache.set(sessionId, { path, at: Date.now() })
  return path
}

// A session's subagent transcripts (in <session>/subagents/, at any depth).
const subagentCache = new Map() // main path -> { at, files }
function subagentFiles(main) {
  const hit = subagentCache.get(main)
  if (hit && Date.now() - hit.at < SUBAGENT_LIST_MS) return hit.files
  const files = []
  const walk = d => {
    try {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = join(d, e.name)
        if (e.isDirectory()) walk(f)
        else if (e.name.endsWith('.jsonl')) files.push(f)
      }
    } catch {}
  }
  walk(join(main.replace(/\.jsonl$/, ''), 'subagents'))
  subagentCache.set(main, { at: Date.now(), files })
  return files
}

// A session's main transcript first, then its subagents' transcripts.
export function transcriptFiles(sessionId) {
  const main = mainTranscript(sessionId)
  return main ? [main, ...subagentFiles(main)] : []
}

export const isSubagentFile = path => path.includes('/subagents/')
export const agentIdOfFile = path => basename(path).replace(/^agent-/, '').replace(/\.jsonl$/, '')

// The complete lines of a file from byte `from`, read a few MB at a time (main transcripts can be hundreds of MB;
// reading one whole would hold several copies of it in memory). A last line without a newline counts only when it
// is already whole JSON (otherwise it is still being written). When done, `state.end` is the byte offset after the
// last line given, to continue from next time.
const LINE_CHUNK_BYTES = 4 << 20
export function* linesOf(path, from = 0, state = {}) {
  const fd = openSync(path, 'r')
  let pos = from, rest = ''
  try {
    const size = fstatSync(fd).size
    const buf = Buffer.alloc(Math.max(0, Math.min(LINE_CHUNK_BYTES, size - from)))
    const decoder = new StringDecoder('utf8') // keeps characters split across chunks whole
    while (pos < size) {
      const n = readSync(fd, buf, 0, Math.min(buf.length, size - pos), pos)
      if (n <= 0) break
      pos += n
      const lines = (rest + decoder.write(buf.subarray(0, n))).split('\n')
      rest = lines.pop()
      yield* lines
    }
  } finally { closeSync(fd) }
  state.end = pos
  if (rest) {
    try { JSON.parse(rest) } catch { state.end = pos - Buffer.byteLength(rest); return }
    yield rest
  }
}

// Calls onLine for each line from `from`; returns the offset to continue from.
export function forEachLine(path, onLine, from = 0) {
  const state = {}
  for (const line of linesOf(path, from, state)) onLine(line)
  return state.end ?? from
}

// forEachLine in chunks, letting other work (page requests) run between them: a big transcript takes seconds to read.
const ASYNC_CHUNK_BYTES = 1 << 20
export async function forEachLineAsync(path, onLine, from = 0) {
  const fh = await open(path, 'r')
  let pos = from, rest = ''
  try {
    const { size } = await fh.stat()
    const buf = Buffer.alloc(Math.max(0, Math.min(ASYNC_CHUNK_BYTES, size - from)))
    const decoder = new StringDecoder('utf8')
    while (pos < size) {
      const { bytesRead: n } = await fh.read(buf, 0, Math.min(buf.length, size - pos), pos)
      if (n <= 0) break
      pos += n
      const lines = (rest + decoder.write(buf.subarray(0, n))).split('\n')
      rest = lines.pop()
      for (const line of lines) onLine(line)
      await yieldToEventLoop()
    }
  } finally { await fh.close() }
  if (rest) {
    try { JSON.parse(rest) } catch { return pos - Buffer.byteLength(rest) }
    onLine(rest)
  }
  return pos
}

// What one kind of reader has made of each file so far, kept up to date by reading only the bytes added since.
// `fresh()`: empty data; `fold(data, line)`: adds a line to it. A file that shrank was rewritten: it starts over.
// read(path) catches up at once; readAsync(path) in chunks (use it before a request reads a file that may be big).
// While an async read of a file is under way, read() returns what it has so far without reading (so no line is
// folded twice) and `entry(path).busy` is set. Options: restore(path) gives a saved { offset, size, data } for a
// file not read yet in this run; saved(path, entry) is told after each read that moved on.
export function incrementalReader(fresh, fold, { restore = () => null, saved = () => {} } = {}) {
  const entries = new Map() // path -> { offset, size, data, busy }
  const entry = path => {
    let e = entries.get(path)
    if (!e) entries.set(path, e = { offset: 0, size: -1, data: fresh(), busy: null, ...restore(path) })
    return e
  }
  // The file's size, after starting over when it shrank; null when there is nothing new to read.
  const due = (path, e) => {
    const size = statSync(path).size
    if (size === e.size) return null
    if (size < e.offset) Object.assign(e, { offset: 0, data: fresh() })
    return size
  }
  return {
    entry,
    read(path) {
      const e = entry(path)
      if (e.busy) return e.data
      const size = due(path, e)
      if (size === null) return e.data
      const data = e.data
      e.offset = forEachLine(path, line => fold(data, line), e.offset)
      e.size = size
      saved(path, e)
      return e.data
    },
    async readAsync(path) {
      const e = entry(path)
      if (!e.busy) {
        const size = due(path, e)
        if (size === null) return e.data
        const data = e.data
        e.busy = forEachLineAsync(path, line => fold(data, line), e.offset)
          .then(offset => { if (e.data === data) { e.offset = offset; e.size = size; saved(path, e) } })
          .finally(() => { e.busy = null })
      }
      await e.busy
      return e.data
    },
    forget: path => entries.delete(path),
  }
}

// Brings `reader` up to date for each file, one file at a time, without blocking requests for long.
export async function readAllAsync(reader, files) {
  for (const f of files) { try { await reader.readAsync(f) } catch {} }
}

// Every billed reply in a transcript: message id -> { model, u: usage, at }.
// A reply can span several lines; the last one wins. Only the bytes added since the last read are read.
export const replies = incrementalReader(() => new Map(), (byMsg, line) => addReply(byMsg, line))
export const readReplies = path => replies.read(path)

// Adds a line's billed reply (if it is one) to `byMsg`.
export function addReply(byMsg, line) {
  if (!line.includes('"usage"')) return
  const reply = parseReply(line)
  if (reply) byMsg.set(reply.id, reply)
}

// One transcript line as a billed reply, or null.
export function parseReply(line) {
  let d
  try { d = JSON.parse(line) } catch { return null }
  const m = d.message
  if (!m?.usage || !m.model || m.model === '<synthetic>') return null
  return { id: m.id ?? d.uuid, model: m.model, u: m.usage, at: Date.parse(d.timestamp) || 0 }
}

// The last model a session's transcript used (for older session files that never recorded one).
const MODEL_SCAN_BYTES = 400_000
const lastModelCache = new Map()
export function lastModelOf(sessionId) {
  if (lastModelCache.has(sessionId)) return lastModelCache.get(sessionId)
  let model
  const main = mainTranscript(sessionId)
  if (main) {
    try {
      const all = [...readTail(main, MODEL_SCAN_BYTES).matchAll(/"model":"(claude-[^"]+)"/g)]
      model = all.at(-1)?.[1]
    } catch {}
  }
  lastModelCache.set(sessionId, model)
  return model
}

// The last `bytes` of a file as text (the first character may be cut).
function readTail(path, bytes) {
  const fd = openSync(path, 'r')
  try {
    const size = fstatSync(fd).size
    const buf = Buffer.alloc(Math.min(bytes, size))
    readSync(fd, buf, 0, buf.length, size - buf.length)
    return buf.toString('utf8')
  } finally { closeSync(fd) }
}

// A message's text without the tags the app adds around it.
export function cleanText(t) {
  return String(t ?? '')
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<t3_context[\s\S]*?<\/t3_context>/g, '')
    .replace(/<(local-command-[a-z]+|command-[a-z]+)>[\s\S]*?<\/\1>/g, '')
    .replace(/\[Attached image[^\]]*\]|\[Image:[^\]]*\]/g, '[image]')
    .trim()
}

// The text blocks of a message's content (a string or a list of blocks), joined.
export const contentText = (content, sep) =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.filter(b => b.type === 'text').map(b => b.text).join(sep) : ''

// An agent's answer without the notebook it may append.
export const stripNotebook = text => (String(text).split('NOTEBOOK:')[0] ?? '')

// "mcp__claude_ai_Figma__get_screenshot" -> "Figma" (the same spelling as the mod's server names).
export function mcpServerOf(tool) {
  const m = /^mcp__(.+?)__/.exec(tool)
  if (!m) return undefined
  const raw = m[1].replace(/^claude_ai_/, '').replace(/^plugin_[^_]+_/, '')
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}
