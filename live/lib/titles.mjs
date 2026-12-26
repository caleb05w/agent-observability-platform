// Session names: T3 Code's name for the chat, else the transcript's title, else the first message.
import { withT3Db } from './t3-db.mjs'
import { SECOND } from './time.mjs'
import { indexGet, indexSet } from './transcript-index.mjs'
import { cleanText, contentText, incrementalReader, mainTranscript } from './transcripts.mjs'

const FIRST_MESSAGE_CHARS = 120

// The last title Claude Code saved (one you or T3 set, else the one it made up), else your first message.
// Only the bytes added since the last read are read, and only complete lines are parsed; what was read is kept on
// disk (transcript-index), so after a restart only the bytes added since are read.
// Also collects the tasks handed to T3 helpers.
const freshTitle = () => ({ title: null, custom: false, first: null, delegated: new Set() })
function foldTitle(t, line) {
  if (line.includes('delegate_task"') && line.includes('"tool_use"')) {
    try {
      for (const c of JSON.parse(line).message?.content ?? []) {
        if (c.type === 'tool_use' && /delegate_task$/.test(c.name) && c.input?.title) t.delegated.add(String(c.input.title))
      }
    } catch {}
    return
  }
  if (!t.first && line.includes('"type":"user"') && !line.includes('"isSidechain":true')) {
    try {
      const text = cleanText(contentText(JSON.parse(line).message?.content, ' '))
      if (text && !text.startsWith('<') && !/^(Delegated task|\[SYSTEM)/.test(text)) t.first = text.replace(/\s+/g, ' ').slice(0, FIRST_MESSAGE_CHARS)
    } catch {}
    return
  }
  if (!line.includes('-title"')) return
  try {
    const d = JSON.parse(line)
    if (d.type === 'custom-title' && d.customTitle) { t.title = d.customTitle; t.custom = true }
    else if (d.type === 'ai-title' && !t.custom && d.aiTitle) t.title = d.aiTitle
  } catch {}
}
export const titleReader = incrementalReader(freshTitle, foldTitle, {
  restore: path => {
    const saved = indexGet('title', path)
    return saved ? { offset: saved.offset, size: saved.size, data: { ...saved.data, delegated: new Set(saved.data.delegated) } } : null
  },
  saved: (path, e) => indexSet('title', path, { offset: e.offset, size: e.size, data: { ...e.data, delegated: [...e.data.delegated] } }),
})
const readTitle = path => titleReader.read(path)
// Reads a session's title in chunks (a first read of a big transcript), so displayTitle then reads little.
export async function readTitleAsync(sessionId) {
  const path = mainTranscript(sessionId)
  if (path) await titleReader.readAsync(path)
}

function transcriptTitle(sessionId) {
  const path = mainTranscript(sessionId)
  if (!path) return null
  const t = readTitle(path)
  return t.title ?? t.first
}

// Titles of the tasks a session handed to T3 helpers. A helper's own session takes its task's title.
export function delegatedTitles(sessionId) {
  const path = mainTranscript(sessionId)
  return path ? [...readTitle(path).delegated] : []
}

// T3's names for its chats (what its sidebar shows), read-only from its database. A Claude session id is
// the T3 provider thread's native id. Missing or busy database: no names.
const T3_REFRESH_MS = 10 * SECOND
let t3Names = new Map(), t3ReadAt = 0
function t3Title(sessionId) {
  if (Date.now() - t3ReadAt > T3_REFRESH_MS) {
    t3ReadAt = Date.now()
    const rows = withT3Db(db => db.prepare(`SELECT json_extract(p.payload_json, '$.nativeThreadRef.nativeId') AS sid, t.title AS title
          FROM orchestration_v2_projection_provider_threads p
          JOIN orchestration_v2_projection_threads t ON t.thread_id = json_extract(p.payload_json, '$.appThreadId')
          WHERE json_extract(p.payload_json, '$.driver') = 'claudeAgent' AND t.deleted_at IS NULL`).all())
    if (rows) t3Names = new Map(rows.filter(r => r.sid && r.title).map(r => [String(r.sid), String(r.title)]))
  }
  return t3Names.get(sessionId) ?? null
}

// The name the dashboard shows; null when nothing can be read.
export function displayTitle(sessionId) {
  try { return t3Title(sessionId) ?? transcriptTitle(sessionId) } catch { return null }
}
export function safeTranscriptTitle(sessionId) {
  try { return transcriptTitle(sessionId) } catch { return null }
}
