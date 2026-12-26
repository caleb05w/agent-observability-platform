// Local web page for the subagent-deck mod: http://localhost:4791
// Each Claude session's mod writes live/sessions/<session-id>.json every 2 seconds; this serves them with
// totals read from the transcripts, and passes presses on the page back to the mod through inbox.jsonl.
// Usage: node server.mjs --help
import './lib/cli.mjs' // first: --help and bad options exit before anything starts
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { activeSessionIds, allMcpHistory, allSessions, knownWin, usageFor, windowChats, windowMs } from './lib/all-view.mjs'
import { costMath } from './lib/cost.mjs'
import { finishedAgents, warmLongTimeframes } from './lib/finished-agents.mjs'
import { sessionHistory, sessionMcp } from './lib/history.mjs'
import { readJsonBody, send, sendJson, sendJsonOr, sendStore } from './lib/http.mjs'
import { MAX_BODY_BYTES, refusal, upgradeRefusal } from './lib/guard.mjs'
import { handleAction } from './lib/inbox.mjs'
import { backfill, EMPTY_MEMORY, readMemory, recordVote } from './lib/memory.mjs'
import { isId, PAGE_PATH, PORT, SESSIONS_DIR } from './lib/paths.mjs'
import { setResolved, trimResolved } from './lib/resolved.mjs'
import { sessionOrchestration } from './lib/orchestration.mjs'
import { sessionIcon } from './lib/project-icon.mjs'
import { deleteOldSessionFiles, forgetSessionLists, hiddenVersion, isHidden, trimHidden, listSessions, rateLimits, rateLimitsAt, readSessionFile, setHidden, setRunHidden, isRunHidden } from './lib/sessions.mjs'
import { codexLimits } from './lib/codex-limits.mjs'
import { createStreamHandler } from './lib/stream.mjs'
import { refuseUpgrade } from './lib/websocket.mjs'
import { HOUR, SECOND } from './lib/time.mjs'
import { refreshUsage, usageHours } from './lib/usage-store.mjs'

const USAGE_REFRESH_MS = 15 * SECOND // also picks up new transcripts
const WARM_START_DELAY_MS = 1 * SECOND
const RELOAD_POLL_MS = 2 * SECOND
const RELOAD_POLL_HIDDEN_MS = 30 * SECOND

mkdirSync(SESSIONS_DIR, { recursive: true }) // first run: the mod may not have written any yet
function tidyUp() {
  deleteOldSessionFiles()
  trimHidden()
  trimResolved()
}
tidyUp()
setInterval(tidyUp, HOUR)
setTimeout(warmLongTimeframes, WARM_START_DELAY_MS) // the usage store is already loaded from disk
refreshUsage()
setInterval(refreshUsage, USAGE_REFRESH_MS)

const param = (url, name) => url.searchParams.get(name)

// Live change notices for open pages (WebSocket /api/ws). A changed file also drops the cached session lists and
// snapshots, so the refetch it triggers sees the new data at once.
// Several open pages refetch on the same change notice. Their shared answers (the session list, the All snapshot)
// are built, serialised and compressed once: reused for SHARED_ANSWER_MS, and dropped as soon as a session file
// changes or the page posts something (hide, resolve, vote…).
const SHARED_ANSWER_MS = 200
const shared = new Map() // key -> { at, value }
function sharedAnswer(key, build) {
  const hit = shared.get(key)
  if (hit && Date.now() - hit.at < SHARED_ANSWER_MS) return hit.value
  const value = build()
  shared.set(key, { at: Date.now(), value })
  return value
}
const forgetShared = () => shared.clear()

const stream = createStreamHandler({
  onChanged: () => { forgetSessionLists(); forgetShared() },
  related: id => {
    const list = listSessions()
    const parent = list.find(s => s.id === id)?.parentId
    return list.filter(s => s.parentId === id || s.id === parent).map(s => s.id)
  },
})

// Finished agents without hidden sessions' ones. The same array is returned until either changes, so its large
// JSON (30 days can be megabytes) is built, hashed and gzipped once, and unchanged polls get 304.
const visibleCache = new Map() // ms -> { rows, hidden, list }
function visibleFinishedAgents(ms) {
  const rows = finishedAgents(ms), hidden = hiddenVersion()
  const hit = visibleCache.get(ms)
  if (hit && hit.rows === rows && hit.hidden === hidden) return hit.list
  const list = rows.filter(r => !isHidden(r.sessionOf) && !(r.sessionOf && isRunHidden(r.sessionOf, { ...r, id: String(r.id).slice(r.sessionOf.length + 1) })))
  visibleCache.set(ms, { rows, hidden, list })
  return list
}

// Read-only routes (any method). `id=all` means the All sessions view.
const codexLimitsSafe = () => { try { return codexLimits() } catch { return null } }

const routes = {
  // limitsAt: when Claude's limits were last reported. codexLimits: the ChatGPT plan's, from Codex's logs (null without them).
  '/api/sessions': (res) => sendJson(res, sharedAnswer('sessions', () => ({ sessions: listSessions(), limits: rateLimits(), limitsAt: rateLimitsAt(), codexLimits: codexLimitsSafe() }))),

  '/api/session': (res, url) => {
    if (param(url, 'id') === 'all') {
      const win = knownWin(param(url, 'win')), only = activeSessionIds(url)
      return sendJson(res, sharedAnswer(`all|${win}|${[...only].sort()}`, () => allSessions(win, only)))
    }
    const id = param(url, 'id') ?? listSessions()[0]?.id
    if (!id || !isId(id)) return send(res, 200, 'application/json', 'null')
    sendJsonOr(res, 'null', () => readSessionFile(id))
  },

  '/api/math': (res, url) => {
    const id = param(url, 'id') ?? ''
    if (id === 'all') {
      const win = knownWin(param(url, 'win'))
      const d = usageFor(win, win === 'active' ? activeSessionIds(url) : null)
      return sendJson(res, { win, usd: d.usd, models: d.models, pace: d.pace, cache: null })
    }
    if (!isId(id)) return send(res, 200, 'application/json', 'null')
    sendJsonOr(res, 'null', () => costMath(id))
  },

  // The usage graph (board #74, #82): spend per hour over the page's timeframe, which the page adds up into a running
  // total. All sessions: "active" = the chats working now, last 24 hours. One session: with the T3 helpers it started
  // ("active" = its last 24 hours).
  '/api/usage-hours': (res, url) => {
    const id = param(url, 'id') ?? ''
    if (id === 'all') {
      const win = knownWin(param(url, 'win'))
      return sendJson(res, usageHours(windowMs(win), win === 'active' ? activeSessionIds(url) : null))
    }
    if (!isId(id)) return send(res, 200, 'application/json', 'null')
    const only = new Set([id, ...listSessions().filter(s => s.parentId === id).map(s => s.id)])
    sendJson(res, usageHours(windowMs(knownWin(param(url, 'win'))), only))
  },

  // Earlier agents: one session's subagents, or every finished agent in a timeframe.
  '/api/history': (res, url) => {
    const id = param(url, 'id') ?? ''
    if (id === 'all') return sendJsonOr(res, '[]', () => visibleFinishedAgents(windowMs(knownWin(param(url, 'win')))))
    if (!isId(id)) return send(res, 200, 'application/json', '[]')
    sendJsonOr(res, '[]', () => sessionHistory(id).filter(h => !isRunHidden(id, h)))
  },

  // The All view's "Previous orchestrators" for a timeframe.
  '/api/chats': (res, url) => sendJsonOr(res, '[]', () => windowChats(knownWin(param(url, 'win')))),

  '/api/mcp-history': (res, url) => {
    const id = param(url, 'id') ?? ''
    if (id === 'all') return sendJson(res, allMcpHistory())
    if (!isId(id)) return send(res, 200, 'application/json', '[]')
    sendJsonOr(res, '[]', () => sessionMcp(id))
  },

  // A session's project routing table (AGENT-ROUTES.md), or null when it has none. The rules board parser stays
  // (sessionOrchestration without options) but the page shows only routes for now (board #16).
  '/api/orchestration': (res, url) => {
    const id = param(url, 'id') ?? ''
    if (!isId(id)) return send(res, 200, 'application/json', 'null')
    sendJsonOr(res, 'null', () => sessionOrchestration(id, { board: false }))
  },

  // A session's project icon (its favicon or app icon, found in its project folder; board #60), or 404.
  // "all" gets the agent-guide project's icon (board #67).
  '/api/project-icon': (res, url) => {
    const id = param(url, 'id') ?? ''
    let icon = null
    try { if (isId(id)) icon = sessionIcon(id) } catch {}
    if (!icon) return send(res, 404, 'text/plain', '')
    res.writeHead(200, { 'content-type': icon.type, 'cache-control': 'max-age=60', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
    res.end(icon.body)
  },

  '/api/memory': (res, url) => {
    const id = param(url, 'id') ?? ''
    const project = id === 'all' ? 'all' : listSessions().find(s => s.id === id)?.project
    sendJson(res, project ? readMemory(project) : EMPTY_MEMORY)
  },

  // Stores the mod writes: the server registry, short agent titles, what each finished agent did
  // ("main:<session>" for a session's main run), and agent grades.
  '/api/servers': (res) => sendStore(res, 'servers.json'),
  '/api/titles': (res) => sendStore(res, 'titles.json'),
  '/api/done': (res) => sendStore(res, 'done.json'),
  '/api/grades': (res) => sendStore(res, 'grades.json'),

  // The page's build time: open tabs reload when the page is rebuilt (data already updates live).
  '/api/build': (res) => {
    let v = 0
    try { v = statSync(PAGE_PATH).mtimeMs } catch {}
    sendJson(res, { v })
  },
}

const postRoutes = {
  // Save, on/off, grades, titles and done-lists, passed to the mod.
  '/api/action': (res, url, body) => {
    try { handleAction(body ?? {}) } catch {}
    send(res, 204, 'text/plain', '')
  },

  '/api/vote': (res, url, body) => {
    try {
      const vote = recordVote(body ?? {})
      if (vote === null) return send(res, 400, 'text/plain', '')
      sendJson(res, { vote })
    } catch {
      send(res, 400, 'text/plain', '')
    }
  },

  '/api/memory/backfill': (res, url) => {
    const id = param(url, 'id') ?? ''
    let queued = 0
    try { if (isId(id)) queued = backfill(id) } catch {}
    sendJson(res, { queued })
  },

  // Hide a session from the dashboard, or show it again with { unhide: true }. Never touches its files.
  // With { runId } it hides one helper run of that session instead (Remove in an opened helper).
  '/api/hide': (res, url, a) => {
    try {
      const id = String(a?.id ?? ''), runId = a?.runId == null ? null : String(a.runId)
      if (!isId(id) || id === 'all') return send(res, 400, 'text/plain', '')
      if (runId != null) {
        if (!setRunHidden(id, runId, !a.unhide)) return send(res, 400, 'text/plain', '')
        forgetSessionLists(); forgetShared()
        return sendJson(res, { id, runId, hidden: !a.unhide })
      }
      setHidden(id, !a.unhide)
      sendJson(res, { id, hidden: !a.unhide })
    } catch {
      send(res, 400, 'text/plain', '')
    }
  },

  // Mark an agent that needs attention (stopped, failed, error) as resolved: { sessionId, runId }.
  '/api/resolve': (res, url, a) => {
    try {
      const sessionId = String(a?.sessionId ?? ''), runId = String(a?.runId ?? '')
      if (!isId(sessionId) || !setResolved(sessionId, runId)) return send(res, 400, 'text/plain', '')
      sendJson(res, { sessionId, runId, resolved: true })
    } catch {
      send(res, 400, 'text/plain', '')
    }
  },
}

// Everything else gets the page, with a small script that reloads it after a rebuild.
// While the tab is hidden it checks every RELOAD_POLL_HIDDEN_MS instead.
const RELOAD_SCRIPT = `<script>(() => { let v = null; const check = async () => { try { const n = (await (await fetch('/api/build')).json()).v; if (v !== null && n !== v) location.reload(); v = n } catch {} setTimeout(check, document.hidden ? ${RELOAD_POLL_HIDDEN_MS} : ${RELOAD_POLL_MS}) }; check() })()</script>`
function sendPage(res) {
  try {
    send(res, 200, 'text/html; charset=utf-8', readFileSync(PAGE_PATH, 'utf8').replace('</body>', RELOAD_SCRIPT + '</body>'))
  } catch {
    send(res, 500, 'text/plain', 'index.html missing')
  }
}

const server = createServer(async (req, res) => {
  const refused = refusal(req, PORT)
  if (refused) return send(res, refused.status, 'text/plain', refused.reason)
  const url = new URL(req.url ?? '/', 'http://localhost')
  try {
    const post = req.method === 'POST' && postRoutes[url.pathname]
    if (post) {
      let body
      try { body = await readJsonBody(req, MAX_BODY_BYTES) } catch (e) {
        if (e.status === 413) res.on('finish', () => req.destroy()) // don't read the rest
        return send(res, e.status ?? 400, 'text/plain', '')
      }
      await post(res, url, body)
      forgetShared()
    } else if (routes[url.pathname]) routes[url.pathname](res, url)
    else sendPage(res)
  } catch (error) {
    console.error(error)
    if (!res.headersSent) send(res, 500, 'text/plain', '')
  }
})

// WebSocket upgrades: only /api/ws?id=<sessionId|all>, with the same Host and Origin checks as other requests.
server.on('upgrade', (req, socket) => {
  socket.on('error', () => {})
  const refused = upgradeRefusal(req, PORT)
  if (refused) return refuseUpgrade(socket, refused.status, refused.reason)
  const url = new URL(req.url ?? '/', 'http://localhost')
  const id = url.searchParams.get('id') ?? 'all'
  if (url.pathname !== '/api/ws' || (id !== 'all' && !isId(id))) return refuseUpgrade(socket, 404, 'Not Found')
  stream.upgrade(req, socket, id)
})

// Exits non-zero so a supervisor notices; launchd waits its throttle interval (10 s by default) before retrying.
server.on('error', error => {
  if (error.code === 'EADDRINUSE') console.error(`subagent-deck: port ${PORT} is already in use (another copy running?). Choose another with --port.`)
  else if (error.code === 'EACCES') console.error(`subagent-deck: not allowed to use port ${PORT}. Choose another with --port.`)
  else console.error(`subagent-deck: ${error.message}`)
  process.exit(1)
})
server.listen(PORT, '127.0.0.1', () => console.log(`subagent-deck on http://localhost:${PORT}`))
