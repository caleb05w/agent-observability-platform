// A session's earlier work, rebuilt from its transcripts: every subagent it ran, and every MCP server it called.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ACTIVITY_LABEL, activityOf } from './activity.mjs'
import { replyTokens, replyUsd } from './pricing.mjs'
import { indexGet, indexSet } from './transcript-index.mjs'
import { addReply, agentIdOfFile, forEachLine, incrementalReader, isSubagentFile, mainTranscript, mcpServerOf, stripNotebook, transcriptFiles } from './transcripts.mjs'

const TEXT_CHARS = 4000
const MAX_SEGMENTS = 300
const THINKING_GAP_MS = 500 // a pause longer than this between a tool result and the next step is thinking
const MERGE_GAP_MS = 3000 // same-kind tool calls closer than this share one timeline segment

// Every subagent this session ran: name, model, when, cost and tokens, brief, answer and timeline.
// Each subagent's transcript is read once, then only its new bytes (traces). Its row is rebuilt only when the file
// grew, and kept on disk (transcript-index) so a restart doesn't read every transcript again. While nothing
// changed, the same array is returned, so its JSON is built once.
const rows = new Map() // path -> { size, row }
const lists = new Map() // sessionId -> { list, rows: Set of its rows }
export function sessionHistory(sessionId) {
  const main = mainTranscript(sessionId)
  if (!main) return []
  const dir = subagentDir(main)
  let names = []
  try { names = readdirSync(dir).filter(n => n.endsWith('.jsonl')) } catch { return [] }
  const out = []
  for (const n of names) out.push(subagentRowOf(join(dir, n)))
  const hit = lists.get(sessionId)
  if (hit && hit.list.length === out.length && out.every(r => hit.rows.has(r))) return hit.list
  const list = out.sort((a, b) => b.startedAt - a.startedAt)
  lists.set(sessionId, { list, rows: new Set(list) })
  return list
}
const subagentDir = main => join(main.replace(/\.jsonl$/, ''), 'subagents')

// Reads every subagent transcript of the session that changed, in chunks, so sessionHistory then reads little.
export async function readHistoryAsync(sessionId) {
  const main = mainTranscript(sessionId)
  if (!main) return
  let names = []
  try { names = readdirSync(subagentDir(main)).filter(n => n.endsWith('.jsonl')) } catch { return }
  for (const n of names) {
    const path = join(subagentDir(main), n)
    try { if (rowFor(path, statSync(path).size)) continue; await traces.readAsync(path) } catch {}
  }
}

// The row kept for a file of this size (from this run, or from disk), or undefined.
function rowFor(path, size) {
  let hit = rows.get(path)
  if (!hit) {
    const saved = indexGet('row', path)
    if (saved?.row) rows.set(path, hit = saved)
  }
  return hit && hit.size === size ? hit.row : undefined
}

function subagentRowOf(path) {
  const st = statSync(path)
  const kept = rowFor(path, st.size)
  if (kept) return kept
  const trace = traces.read(path)
  const row = subagentRow(path, st, trace)
  if (traces.entry(path).busy) return row // read only in part so far: not kept
  rows.set(path, { size: st.size, row })
  indexSet('row', path, { size: st.size, row })
  return row
}

function subagentRow(path, st, trace) {
  let meta = {}
  try { meta = JSON.parse(readFileSync(path.replace(/\.jsonl$/, '.meta.json'), 'utf8')) } catch {}
  let start = Infinity, end = 0, usd = 0, tokens = 0, model = null
  for (const { model: m, u, at } of trace.replies.values()) {
    model = m
    if (at) { start = Math.min(start, at); end = Math.max(end, at) }
    usd += replyUsd(m, u)
    tokens += replyTokens(u)
  }
  if (start === Infinity) start = st.birthtimeMs
  const { brief, result, segments, errors } = traceSummary(trace)
  return { id: agentIdOfFile(path), label: meta.description || meta.agentType || 'Agent', type: meta.agentType, model, startedAt: start, endedAt: end || st.mtimeMs, usd, tokens, brief, result, segments, errors }
}

// What an agent was asked, what it answered, and a timeline of its tool calls (same segment shape as the mod's),
// and its billed replies (see readReplies), built line by line.
const newTrace = () => ({ brief: '', result: '', errors: 0, segments: [], open: new Map(), lastResultAt: 0, replies: new Map() })
function foldTrace(t, line) {
  if (!line) return
  addReply(t.replies, line)
  let d
  try { d = JSON.parse(line) } catch { return }
  const at = Date.parse(d.timestamp) || 0
  const content = d.message?.content
  const { segments, open } = t
  if (d.type === 'user') {
    if (!t.brief) t.brief = typeof content === 'string' ? content : (content?.find?.(c => c.type === 'text')?.text ?? '')
    for (const c of Array.isArray(content) ? content : []) {
      if (c.type !== 'tool_result') continue
      if (c.is_error) t.errors++
      const seg = open.get(c.tool_use_id)
      if (seg) { seg.end = Math.max(seg.start + 1, at); open.delete(c.tool_use_id) }
      t.lastResultAt = Math.max(t.lastResultAt, at)
    }
  } else if (d.type === 'assistant' && Array.isArray(content)) {
    if (t.lastResultAt && at - t.lastResultAt > THINKING_GAP_MS && open.size === 0) {
      segments.push({ act: 'thinking', key: 'thinking', label: 'Thinking', start: t.lastResultAt, end: at, tokensAtStart: 0, tokens: 0 })
      t.lastResultAt = 0
    }
    for (const c of content) {
      if (c.type === 'text' && c.text?.trim()) t.result = c.text
      if (c.type !== 'tool_use') continue
      const server = mcpServerOf(c.name)
      const act = activityOf(c.name)
      const key = server ? `${server}:${act}` : act
      const last = segments[segments.length - 1]
      if (last && last.key === key && at - last.end < MERGE_GAP_MS) { open.set(c.id, last); continue }
      const seg = { act, key, label: server ?? ACTIVITY_LABEL[act], server, start: at, end: at + 1, tokensAtStart: 0, tokens: 0 }
      segments.push(seg)
      open.set(c.id, seg)
    }
  }
  // Only the last MAX_SEGMENTS are shown: older ones go (a tool result for one of them then changes nothing shown).
  if (segments.length > 2 * MAX_SEGMENTS) segments.splice(0, segments.length - MAX_SEGMENTS)
}
const traces = incrementalReader(newTrace, foldTrace)

// A trace as shown. Segments are copies: the trace's own keep changing as the file grows.
const traceSummary = t => ({
  brief: t.brief.slice(0, TEXT_CHARS),
  result: stripNotebook(t.result).trim().slice(0, TEXT_CHARS),
  segments: t.segments.slice(-MAX_SEGMENTS).map(s => ({ ...s })),
  errors: t.errors,
})

// The same for a whole file, read now (exported for tests).
export function readTrace(path) {
  const t = newTrace()
  forEachLine(path, line => foldTrace(t, line))
  return traceSummary(t)
}

// Every MCP server this session (and its subagents) called: calls, tools used, first and last use, which agents.
// Only the bytes added since the last read are read.
export const mcpCalls = incrementalReader(() => [], (calls, line) => addMcpCalls(calls, line))
function addMcpCalls(calls, line) {
  if (!line.includes('"mcp__')) return
  try {
    const d = JSON.parse(line)
    if (d.type !== 'assistant') return
    for (const c of d.message?.content ?? []) {
      if (c.type !== 'tool_use' || !String(c.name).startsWith('mcp__')) continue
      calls.push({ server: mcpServerOf(c.name), tool: String(c.name).replace(/^mcp__.+?__/, ''), at: Date.parse(d.timestamp) || 0 })
    }
  } catch {}
}

export function sessionMcp(sessionId) {
  const per = {}
  for (const f of transcriptFiles(sessionId)) {
    const agent = isSubagentFile(f) ? agentIdOfFile(f) : 'main'
    for (const c of mcpCalls.read(f)) {
      const x = (per[c.server] ??= { server: c.server, calls: 0, tools: {}, firstAt: Infinity, lastAt: 0, agents: new Set() })
      x.calls++
      x.tools[c.tool] = (x.tools[c.tool] ?? 0) + 1
      x.firstAt = Math.min(x.firstAt, c.at)
      x.lastAt = Math.max(x.lastAt, c.at)
      x.agents.add(agent)
    }
  }
  return Object.values(per)
    .map(x => ({ ...x, agents: [...x.agents], tools: toolCounts(x.tools) }))
    .sort((a, b) => b.lastAt - a.lastAt)
}

// { name: count } -> [{ name, n }], most used first.
export const toolCounts = tools => Object.entries(tools).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }))
