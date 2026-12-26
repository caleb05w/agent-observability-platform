// The page's state: what the server sent (polled every 1.5s) plus what you opened, folded and chose.
// One mutable store. Your actions (deck.render) re-render every subscriber; data from a poll (deck.changed) only when
// it really changed, and components that use useDeckOn() only when the data they watch changed.
import { useRef, useSyncExternalStore } from 'react'
import { api } from './api'
import { readJSON, writeJSON, readSession, writeSession } from './storage'
import { localId } from '../lib/ids'
import { share } from '../lib/share'
import { MINUTE } from '../lib/format'
import { buildModel, type Model } from '../lib/tree'
import { defaultSession } from '../lib/defaultSession'
import { WINS, type Chat, type CodexLimits, type Subscription, type CostMath, type DoneEntry, type Grade, type Limit, type McpRow, type Orchestration, type Memory, type Run, type Session, type Snap, type Win, type Hours } from '../lib/types'

type Prefs = { stats: boolean; agents: boolean; tasks: boolean; chats: boolean; mcp: boolean; memory: boolean; msgAnim: boolean; folders: boolean }
// The settings menu, in groups: sections shown on the page, then how the agent list behaves. (Light mode follows, apart.)
export const PREF_GROUPS: [keyof Prefs, string][][] = [
  [['stats', 'Cost & tokens'], ['agents', 'Agents'], ['tasks', 'Tasks'], ['chats', 'Previous orchestrators'], ['mcp', 'MCP servers'], ['memory', 'Project memory']],
  [['folders', 'Folders'], ['msgAnim', 'Message animation']],
]
const defaultPrefs: Prefs = { stats: true, agents: true, tasks: true, chats: true, mcp: true, memory: true, msgAnim: true, folders: false }

// Browser storage keys. Session storage is per tab; prefs are remembered everywhere.
const KEY = {
  open: 'deck-open', hist: 'deck-hist', asks: 'deck-asks', win: 'deck-win',
  memOpen: 'deck-mem-open', memMore: 'deck-mem-more', prefs: 'deck-show', ring: 'deck-ring', sec: 'deck-sec',
}

const POLL_MS = 1500
const HIDDEN_POLL_MS = 15_000 // while the page isn't visible (a hidden tab or a collapsed side panel)
// While the live socket (/api/ws) is up, a change notice refetches at once; the poll is only a safety net.
// A WebSocket, not a server-sent event stream: many dashboard tabs in one browser would otherwise use up its
// few connections per server and leave every fetch waiting.
const SOCKET_POLL_MS = 5000
const SOCKET_RETRY_MIN_MS = 2000 // a closed socket (or a server without one) is tried again after this, doubling
const SOCKET_RETRY_MAX_MS = 30_000
// Change notices come in bursts (All sessions hears every chat): the first one after a quiet spell refetches at once,
// then at most one refetch per gap.
const CHANGE_GAP_MS = 300
const CHANGE_GAP_ALL_MS = 1000
const SIDE_DATA_MS = 10_000 // math, history, MCP and memory refresh at most this often, and only after the session changed
const SIDE_IDLE_MS = 60_000 // ...or after this long when nothing changed
const MOD_ANSWER_MS = 4000 // after asking the mod for titles, grades or done lists, look for its answer this soon
const LONG_HISTORY_MS = 60_000 // All sessions' 7d/30d Earlier agents (megabytes): at most this often
// A session's data is fetched again only when its file changed (its updatedAt in /api/sessions), or after this long
// (the server also corrects it from other sources: T3's run records, resolved agents, usage totals).
const UNCHANGED_REFRESH_MS = 5000
// The page keeps going when a request fails (the next poll tries again), but says so in the console, once per kind.
const logged = new Set<string>()
const logOnce = (what: string) => (e: unknown) => {
  if (logged.has(what)) return
  logged.add(what)
  console.warn(`[deck] ${what} failed; the page keeps going and tries again on the next poll`, e)
}
const TITLE_WAIT_MS = 1500 // rows wait this long for short titles on first load, then show full ones
const HIDE_SETTLE_MS = 4000 // a hidden session stays out this long after the server answered, until its list agrees
const REMOVE_SETTLE_MS = 15_000 // a removed helper stays out this long, past the next history refresh (SIDE_DATA_MS)

class Deck {
  // ----- from the server -----
  sessions: Session[] = []
  limits: Limit[] = []
  limitsAt: number | null = null // when Claude's limits were last reported
  codexLimits: CodexLimits | null = null
  snap: Snap | null = null
  lastSnap: Snap | null = null // the last non-null snap, drawn while the body fades out
  childSnaps = new Map<string, Snap>() // session id → snapshot, for delegated T3 tasks
  math: CostMath | null = null
  // The usage graph's spend per hour (board #74, #82), for this session id and timeframe. Replaced only when a figure
  // changes, so the graph (which watches only this) redraws only then, not on every poll.
  hours: (Hours & { key: string }) | null = null
  mathAt = 0
  mcpHist: { id: string; rows: McpRow[] } | null = null
  memory: Memory | null = null
  orch = new Map<string, { at: number; data: Orchestration | null }>() // session id → its rules board and routes
  agentHist: { id: string; rows: Run[] } | null = null
  titles: Record<string, string> | null = null
  grades: Record<string, Grade> | null = null
  done: Record<string, DoneEntry> | null = null // finished agents' completed items, by agent id
  loadedOnce = false
  introUntil = 0 // until then the page is painting a session for the first time: nothing plays its entrance
  firstSnapAt = 0

  // ----- yours -----
  chosen: string | null = location.hash.slice(1) || null
  viewChild: string | null = null // a helper session opened with "View details" (kept in memory, never in the address)
  loadingFor: string | null = 'first' // the session being switched to, while its data loads
  openState: Record<string, boolean> = readJSON('session', KEY.open, {})
  detailState: Record<string, boolean> = {} // rows you opened: every row starts closed on each page load, and only a click opens one
  briefOpen = new Set<string>()
  askOpen = new Map<string, boolean>() // an ask you opened or closed (all start closed)
  saving = new Map<string, number>() // run id → time pressed
  toggling = new Map<string, { on: boolean; at: number }>() // helper name → wanted state
  histOpen = readSession(KEY.hist) === '1'
  asksOpen = readSession(KEY.asks) === '1' // Tasks: the requests past the first few
  revealing: string | null = null // an agent row to scroll to (from Tasks)
  memOpen = new Set<string>(readJSON<string[]>('session', KEY.memOpen, []))
  memMore: Record<string, boolean> = readJSON('session', KEY.memMore, {})
  secShut: Record<string, boolean> = readJSON('local', KEY.sec, {}) // section panels you collapsed (board #73), remembered everywhere
  menuOpen = false
  costOpen = false // the timeframe menu under the top bar's total cost
  settingsOpen = false
  prefs: Prefs = { ...defaultPrefs, ...readJSON<Partial<Prefs>>('local', KEY.prefs, {}) }
  ring: Subscription = readJSON<Subscription>('local', KEY.ring, 'claude') // which subscription the top-bar ring shows
  titlesAsked = new Set<string>()
  gradesAsked = new Set<string>()
  doneAsked = new Set<string>()
  // All sessions: the timeframe (remembered per tab), the chats it shows as working (sent for "Active"), and its chat list.
  win: Win = (WINS as readonly string[]).includes(readSession(KEY.win) ?? '') ? readSession(KEY.win) as Win : '24h'
  activeIds: string[] = []
  chats: { win: Win; rows: Chat[] } | null = null
  hiding = new Set<string>() // sessions just hidden here, kept out until the server's list agrees
  removing = new Set<string>() // "<sessionId>:<runId>" helpers removed here; kept out at once, before the server agrees
  resolving = new Set<string>() // "<sessionId>:<runId>" marked resolved here; shown resolved at once, before the server agrees

  // ----- subscription -----
  private version = 0
  ui = 0 // bumped by your actions only: every useDeckOn() component re-renders then
  childV = 0 // bumped when childSnaps changes (the model reads helpers' own sessions)
  private subs = new Set<() => void>()
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  getVersion = () => this.version
  render = () => { this.ui++; this.version++; for (const f of this.subs) f() }
  // New data from the server (it differs from what we had): useDeck() components re-render, useDeckOn() ones only if
  // what they watch changed.
  changed = () => { this.version++; for (const f of this.subs) f() }
  // Keep `v` in field `k`, reusing the parts that did not change (lib/share.ts). True when something changed.
  private put<K extends keyof this>(k: K, v: this[K]): boolean {
    const s = share(this[k], v)
    if (s === this[k]) return false
    this[k] = s
    return true
  }
  // The session list, when the model of `snap` reads it (T3 helpers: delegated runs, or All sessions' helperMains);
  // else null, so a session list that changes every poll doesn't rebuild a model that never looks at it.
  get sessionIds() { return this.sessions.map(s => s.id).join(',') } // which sessions are listed (a string: compares by value)
  sessionsFor(snap: Snap | null) { return snap && (snap.helperMains || snap.runs?.some(r => r.type === 'delegated')) ? this.sessions : null }
  // The model of the shown snap, built once per snap (and rebuilt after your actions or a helper session loads).
  private modelKey: unknown[] = []
  private modelVal: Model | null = null
  model(snap: Snap): Model {
    const key = [snap, this.sessionsFor(snap), this.ui, this.childV]
    if (!this.modelVal || key.some((v, i) => v !== this.modelKey[i])) { this.modelVal = buildModel(snap); this.modelKey = key }
    return this.modelVal
  }

  // ----- reading -----
  // Finished agents and MCP history of the shown session (empty while another session's are still loaded).
  get agentRows(): Run[] {
    const rows = this.agentHist?.id === this.snap?.sessionId ? this.agentHist!.rows : []
    return this.removing.size ? rows.filter(h => !this.removing.has((h.sessionOf ?? this.snap?.sessionId) + ':' + localId(h))) : rows
  }
  get mcpRows(): McpRow[] { return this.mcpHist?.id === this.snap?.sessionId ? this.mcpHist!.rows : [] }
  // The session a T3 delegated task runs in: the newest other session titled like the task.
  taskSession(label?: string) {
    return this.sessions.filter(x => (x.title === label || x.rawTitle === label) && x.id !== this.snap?.sessionId).sort((a, b) => b.updatedAt - a.updatedAt)[0]
  }
  // A T3 helper's own main run: from All sessions' helperMains when it has it, else from the helper's fetched session.
  helperMain(sessionId: string): Run | undefined {
    return this.snap?.helperMains?.[sessionId]?.main ?? this.childSnaps.get(sessionId)?.runs?.find(x => x.id === 'main')
  }
  // A session's rules board and routes (refetched at most every SIDE_DATA_MS; the server re-reads the files when they change).
  orchestrationOf(sessionId: string): Orchestration | null {
    const hit = this.orch.get(sessionId)
    if (!hit || Date.now() - hit.at > SIDE_DATA_MS) {
      this.orch.set(sessionId, { at: Date.now(), data: hit?.data ?? null })
      api.orchestration(sessionId).then(d => {
        const was = this.orch.get(sessionId)?.data ?? null
        const data = share(was, d ?? null)
        this.orch.set(sessionId, { at: Date.now(), data })
        if (data !== was) this.render()
      }).catch(logOnce('orchestration'))
    }
    return hit?.data ?? null
  }
  // Load a session's snapshot into childSnaps once (Previous orchestrators open with it).
  ensureChildSnap(id: string) {
    if (this.childSnaps.has(id)) return
    this.childSnaps.set(id, { sessionId: id })
    api.session(id).then(d => { if (d) { this.childSnaps.set(id, d); this.childV++; this.render() } }).catch(logOnce('session'))
  }

  // ----- loading -----
  // What was last fetched for each key ("snap:<id><window>", "child:<id>"): the session's updatedAt then, and when.
  private fetched = new Map<string, { stamp: number; at: number }>()
  private isFresh(key: string, stamp: number) {
    const f = this.fetched.get(key)
    return !!f && f.stamp === stamp && Date.now() - f.at < UNCHANGED_REFRESH_MS
  }
  private noteFetched(key: string, stamp: number) { this.fetched.set(key, { stamp, at: Date.now() }) }
  private historyAt = new Map<string, number>() // history key → when fetched
  // Polls can overlap (the 1.5s loop, a session switch, a hash change): only the newest one's answers are used.
  private pollSeq = 0
  // One fetch at a time for the loop and change notices: a notice during a fetch runs one more right after.
  private polling: Promise<void> | null = null
  private pollAgain = false
  refresh(): Promise<void> {
    if (this.polling) { this.pollAgain = true; return this.polling }
    this.polling = this.poll().finally(() => {
      this.polling = null
      if (this.pollAgain) { this.pollAgain = false; this.refresh() }
    })
    return this.polling
  }

  // ----- live socket -----
  socketUp = false
  private socket: WebSocket | null = null
  private socketView = ''
  private socketRetryAt = 0
  private socketRetryMs = SOCKET_RETRY_MIN_MS
  // Listen for changes to the shown view (a session id, or "all"); reconnects when the view changes.
  // Messages: {"type":"change","ids":[...changed session ids]}.
  private watch(view: string) {
    if (document.hidden || typeof WebSocket === 'undefined') return this.unwatch()
    if (this.socket && this.socketView === view) return
    this.unwatch()
    if (Date.now() < this.socketRetryAt) return
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws?id=${encodeURIComponent(view)}`)
    this.socket = ws
    this.socketView = view
    ws.onopen = () => { this.socketUp = true; this.socketRetryMs = SOCKET_RETRY_MIN_MS }
    ws.onmessage = e => { try { if (JSON.parse(String(e.data))?.type === 'change') this.onChange() } catch (err) { logOnce('socket message')(err) } }
    ws.onclose = () => {
      if (this.socket !== ws) return // closed on purpose (view change, page hidden)
      this.socket = null
      this.socketView = ''
      this.socketUp = false
      this.socketRetryAt = Date.now() + this.socketRetryMs
      this.socketRetryMs = Math.min(SOCKET_RETRY_MAX_MS, this.socketRetryMs * 2)
    }
  }
  private lastChangeFetch = 0
  private changeTimer = 0
  private onChange() {
    if (this.changeTimer) return
    const wait = this.lastChangeFetch + (this.socketView === 'all' ? CHANGE_GAP_ALL_MS : CHANGE_GAP_MS) - Date.now()
    const go = () => { this.changeTimer = 0; this.lastChangeFetch = Date.now(); this.refresh() }
    if (wait <= 0) go()
    else this.changeTimer = window.setTimeout(go, wait)
  }
  private unwatch() {
    const ws = this.socket
    this.socket = null
    this.socketView = ''
    this.socketUp = false
    ws?.close()
  }


  async poll() {
    const seq = ++this.pollSeq
    const stale = () => seq !== this.pollSeq
    try {
      const list = await api.sessions()
      if (stale()) return
      let every: (Session & { hidden?: boolean })[] = Array.isArray(list) ? list : list?.sessions ?? []
      const was = [this.loadedOnce, this.loadingFor, this.chosen, this.firstSnapAt]
      let dirty = this.put('limits', list?.limits ?? [])
      // When Claude's limits were reported: kept to the minute (it only marks old figures), so it doesn't change every poll.
      dirty = this.put('limitsAt', list?.limitsAt ? Math.floor(list.limitsAt / MINUTE) * MINUTE : null) || dirty
      dirty = this.put('codexLimits', list?.codexLimits ?? null) || dirty
      // Hidden sessions leave the menu and the lists, but still count in the All row's spend and weekly share.
      // A chat counts as working while its T3 helpers do, even between its own turns.
      const helpersWorking = new Map<string, number>()
      for (const s of every) if (s.parentId && s.isLive && s.working) helpersWorking.set(s.parentId, (helpersWorking.get(s.parentId) ?? 0) + s.working)
      if (helpersWorking.size) every = every.map(s => helpersWorking.has(s.id) ? { ...s, working: (s.working ?? 0) + helpersWorking.get(s.id)! } : s)
      const sessions: Session[] = every.filter(s => !s.hidden && !this.hiding.has(s.id))
      if (this.chosen && this.chosen !== 'all' && every.some(s => s.id === this.chosen) && !sessions.some(s => s.id === this.chosen)) { this.chosen = 'all'; history.replaceState(null, '', '#all') }
      sessions.unshift(allSessionsRow(every))
      dirty = this.put('sessions', sessions) || dirty
      // A helper's own session opens only from "View details": a reload never lands inside one.
      const asked = this.chosen && sessions.find(s => s.id === this.chosen)
      if (asked && asked.parentId) { this.chosen = asked.parentId; history.replaceState(null, '', '#' + this.chosen) }
      let pick = (this.viewChild && sessions.find(s => s.id === this.viewChild)) || (this.chosen && sessions.find(s => s.id === this.chosen))
      // No session in the link: open the chat that last did work, and keep it (in the link too) so the page never
      // switches to another chat by itself.
      if (!pick && (pick = defaultSession(sessions))) { this.chosen = pick.id; history.replaceState(null, '', '#' + pick.id) }
      const w = pick?.id === 'all' ? this.winQuery() : '', askedWin = this.win
      // Unchanged since the last fetch: keep the snap we have. All sessions changes when any session does.
      const snapKey = 'snap:' + (pick?.id ?? '') + w
      const stamp = pick?.id === 'all' ? Math.max(0, ...every.map(s => s.updatedAt || 0)) : pick?.updatedAt ?? 0
      const reuse = !!pick && this.snap?.sessionId === pick.id && this.isFresh(snapKey, stamp)
      if (pick) this.watch(pick.id)
      const fresh = reuse ? this.snap : pick ? await api.session(pick.id, w) : null
      if (pick && !reuse) this.noteFetched(snapKey, stamp)
      // A newer poll, or a timeframe switch while this was loading: drop this answer.
      if (stale() || (pick?.id === 'all' && askedWin !== this.win)) return
      // The server stamps All sessions with the time it answered. With nothing working that stamp is all that moved:
      // keep the old one, so an idle poll changes nothing and re-renders nothing.
      const same = fresh && this.snap && fresh.sessionId === this.snap.sessionId && !(fresh.runs ?? []).some((r: Run) => r.now !== 'done')
      dirty = this.put('snap', same ? { ...fresh, updatedAt: this.snap!.updatedAt } : fresh) || dirty
      if (this.snap) this.lastSnap = this.snap
      dirty = this.settleResolving() || dirty
      if (this.snap && !this.firstSnapAt) { this.firstSnapAt = Date.now(); setTimeout(this.render, TITLE_WAIT_MS + 50) }
      this.loadedOnce = true
      if (this.loadingFor === 'first') this.loadingFor = null
      this.loadTaskSessions()
      // Side data: after the session changed (at most every SIDE_DATA_MS), else every SIDE_IDLE_MS.
      const since = Date.now() - this.mathAt
      const soon = !!this.sideSoonAt && Date.now() >= this.sideSoonAt
      if (pick && (this.math?.id !== pick.id || (this.snap !== this.sideSnap && since > SIDE_DATA_MS) || since > SIDE_IDLE_MS || soon)) {
        this.sideSnap = this.snap
        this.sideSoonAt = 0
        this.loadSideData(pick.id, w, askedWin)
      }
      if (dirty || [this.loadedOnce, this.loadingFor, this.chosen, this.firstSnapAt].some((v, i) => v !== was[i])) this.changed()
    } catch (e) { logOnce('poll')(e) }
  }
  private sideSnap: Snap | null = null // the snap the side data was last fetched for
  private sideSoonAt = 0
  // The page asked the mod for titles, grades or done lists: fetch the side data again a few seconds from now.
  sideSoon() { if (!this.sideSoonAt) this.sideSoonAt = Date.now() + MOD_ANSWER_MS }
  // Delegated T3 tasks: keep their own sessions' snapshots (live ones whenever their file changed, finished ones once).
  private loadTaskSessions() {
    const asked = new Set<string>()
    for (const r of this.snap?.runs ?? []) {
      if (r.type !== 'delegated' || r.source === 'orca') continue
      const s = this.taskSession(r.label)
      if (!s || asked.has(s.id) || this.snap?.helperMains?.[s.id]) continue
      const key = 'child:' + s.id
      if (this.childSnaps.has(s.id) && (!s.isLive || this.isFresh(key, s.updatedAt))) continue
      asked.add(s.id)
      this.noteFetched(key, s.updatedAt)
      api.session(s.id).then(d => { if (d && share(this.childSnaps.get(s.id), d) !== this.childSnaps.get(s.id)) { this.childSnaps.set(s.id, d); this.childV++; this.changed() } }).catch(logOnce('session'))
    }
  }
  // Everything besides the snapshot. All sessions answers for the timeframe asked; a late answer for an old one is dropped.
  private loadSideData(id: string, w: string, askedWin: Win) {
    this.mathAt = Date.now()
    const current = () => id !== 'all' || askedWin === this.win
    const isMap = (d: unknown) => !!d && typeof d === 'object' && !Array.isArray(d)
    // Each answer is kept only when it differs from what we have; then the page re-renders.
    const got = <K extends keyof this>(k: K) => (v: this[K]) => { if (this.put(k, v)) this.changed() }
    api.mcpHistory(id).then(rows => got('mcpHist')({ id, rows })).catch(logOnce('mcp-history'))
    api.memory(id).then(d => got('memory')({ id, ...d })).catch(logOnce('memory'))
    // Long timeframes' history is large and changes slowly (agents finishing now come from the live data anyway).
    const histKey = id + w, long = id === 'all' && (askedWin === '7d' || askedWin === '30d')
    if (!long || this.agentHist?.id !== id || Date.now() - (this.historyAt.get(histKey) ?? 0) > LONG_HISTORY_MS) {
      this.historyAt.set(histKey, Date.now())
      api.history(id, w).then(rows => { if (current()) got('agentHist')({ id, rows }) }).catch(logOnce('history'))
    }
    if (id === 'all') api.chats(w).then(rows => { if (Array.isArray(rows) && askedWin === this.win) got('chats')({ win: askedWin, rows }) }).catch(logOnce('chats'))
    // Titles render as soon as they come, so the first paint already has short titles.
    api.titles().then(t => { if (isMap(t)) got('titles')(t) }).catch(logOnce('titles'))
    // Without /api/done (older mod versions), finished agents' lists simply don't show.
    api.done().then(d => { if (isMap(d)) got('done')(d) }).catch(logOnce('done'))
    api.grades().then(g => { if (isMap(g)) got('grades')(g) }).catch(logOnce('grades'))
    api.math(id, w).then(m => { if (current()) got('math')(m && { ...m, id }) }).catch(logOnce('math'))
    // The usage graph follows the timeframe in both views (#82): one session sends it too.
    const hoursKey = id + '|' + askedWin
    api.hours(id, id === 'all' ? w : '&win=' + askedWin).then((d: Hours | null) => {
      if (askedWin !== this.win || !d || !Array.isArray(d.usd) || !Array.isArray(d.tokens)) return
      const h = this.hours
      if (h?.key === hoursKey && h.start === d.start && h.usd.length === d.usd.length && h.usd.every((v, i) => v === d.usd[i]) && h.tokens.every((v, i) => v === d.tokens[i])) return
      this.hours = { ...d, key: hoursKey }
      this.changed()
    }).catch(logOnce('usage-hours'))
  }
  start() {
    let timer = 0
    const loop = async () => {
      clearTimeout(timer)
      await this.refresh()
      clearTimeout(timer)
      timer = window.setTimeout(loop, document.hidden ? HIDDEN_POLL_MS : this.socketUp ? SOCKET_POLL_MS : POLL_MS)
    }
    loop()
    // Hidden: drop the socket. Shown again: refresh now and go back to the fast pace (the socket reconnects).
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.unwatch(); else loop() })
    addEventListener('hashchange', () => { this.chosen = location.hash.slice(1) || null; this.poll() })
  }

  // Waiting for the session we switched to (or the first load, or first short titles): show the skeleton.
  get waiting() {
    const lf = this.loadingFor
    const w = lf && (lf === 'first' ? !this.sessions.length && !this.loadedOnce : this.snap?.sessionId !== lf)
    if (!w) this.loadingFor = null
    if (w) return true
    return !!this.snap && !this.titles && Date.now() - this.firstSnapAt < TITLE_WAIT_MS
  }

  // ----- actions -----
  post(body: Record<string, unknown>) { if (this.snap) api.action(this.snap.sessionId, body) }
  openKey = (id: string) => (this.snap?.sessionId ?? '') + ':' + id
  // Main conversations (each chat's, in All sessions) and projects start unfolded, so their working agents show.
  isOpen = (id: string) => this.openState[this.openKey(id)] ?? (id === 'main' || String(id).endsWith(':main') || String(id).startsWith('project:'))
  detailOpen = (id: string) => !!this.detailState[this.openKey(id)]
  setMenu(open: boolean) { if (this.menuOpen !== open) { this.menuOpen = open; this.render() } }
  setCost(open: boolean) { if (this.costOpen !== open) { this.costOpen = open; this.render() } }
  setSettings(open: boolean) { if (this.settingsOpen !== open) { this.settingsOpen = open; this.render() } }
  // Switching shows the skeleton at once (and the new name), instead of the old session lingering.
  startSwitch(id: string | null | undefined) {
    this.loadingFor = id ?? null
    scrollTo(0, 0)
    this.render()
  }
  choose(id: string) {
    this.chosen = id
    this.viewChild = null
    if (id !== this.snap?.sessionId) this.startSwitch(id)
    history.replaceState(null, '', '#' + id)
    this.menuOpen = false
    this.render()
    this.poll()
  }
  // Hide a session from the dashboard (its files are kept). Viewing it? Go to All sessions.
  hide(id: string) {
    this.hiding.add(id)
    this.sessions = this.sessions.filter(s => s.id !== id)
    api.hide(id).finally(() => setTimeout(() => this.hiding.delete(id), HIDE_SETTLE_MS))
    if (this.chosen === id || this.snap?.sessionId === id) this.choose('all')
    else this.render()
  }
  back() {
    this.viewChild = null
    this.startSwitch(this.chosen ?? this.sessions.find(x => x.id === this.snap?.sessionId)?.parentId)
    this.poll()
  }
  view(sessionId: string) { this.viewChild = sessionId; this.startSwitch(sessionId); this.poll() }
  toggleFold(id: string, to?: boolean) {
    this.openState[this.openKey(id)] = to ?? !this.isOpen(id)
    writeJSON('session', KEY.open, this.openState)
    this.render()
  }
  // Pin or unpin a row's card (board #52). A card may hold rows with cards of their own (an orchestrator's earlier agents).
  toggleDetail(id: string) {
    const key = this.openKey(id)
    if (this.detailState[key]) delete this.detailState[key]
    else this.detailState[key] = true
    this.render()
  }
  // Escape: close every pinned card. Returns the row id of the last one pinned, or null when none was.
  closeDetail(): string | null {
    const pre = (this.snap?.sessionId ?? '') + ':'
    const keys = Object.keys(this.detailState).filter(k => this.detailState[k] && k.startsWith(pre))
    if (!keys.length) return null
    this.detailState = {}
    this.render()
    return keys[keys.length - 1].slice(pre.length)
  }
  toggleAsk(key: string, wasOpen: boolean) { this.askOpen.set(key, !wasOpen); this.render() }
  toggleBrief(id: string) { this.briefOpen.has(id) ? this.briefOpen.delete(id) : this.briefOpen.add(id); this.render() }
  save(id: string) { this.saving.set(id, Date.now()); this.post({ kind: 'save', id }); this.render() }
  // Clear an agent's needs-attention marker (dashboard only). It then leaves Agents like any finished agent.
  // Shown resolved at once; put back if the server didn't store it.
  resolve(sessionId: string, runId: string) {
    const key = sessionId + ':' + runId
    this.resolving.add(key)
    this.render()
    api.resolve(sessionId, runId).then(ok => { if (!ok) { this.resolving.delete(key); this.render() } })
  }
  // Remove a helper from the dashboard (hidden, never deleted; its cost stays in the totals). Gone at once;
  // put back if the server didn't store it.
  removeRun(sessionId: string, runId: string) {
    const key = sessionId + ':' + runId
    this.removing.add(key)
    this.render()
    api.hideRun(sessionId, runId).then(ok => {
      if (!ok) { this.removing.delete(key); this.render(); return }
      this.mathAt = 0 // refetch the earlier agents soon, without it
      setTimeout(() => this.removing.delete(key), REMOVE_SETTLE_MS)
    })
  }
  // Resolved runs the server now sends without attention no longer need the local override.
  private settleResolving(): boolean {
    if (!this.resolving.size || !this.snap) return false
    const n = this.resolving.size
    for (const r of this.snap.runs ?? []) if (!r.attention) this.resolving.delete((r.sessionOf ?? this.snap.sessionId) + ':' + localId(r))
    return this.resolving.size !== n
  }
  toggleHelper(name: string, wasOn: boolean) { this.toggling.set(name, { on: !wasOn, at: Date.now() }); this.post({ kind: 'toggle', name }); this.render() }
  winQuery() { return '&win=' + this.win + (this.win === 'active' ? '&s=' + this.activeIds.join(',') : '') }
  // A new timeframe: refetch its totals, math, chats and earlier agents now.
  setWin(w: Win) {
    if (w === this.win) return
    this.win = w
    writeSession(KEY.win, w)
    this.mathAt = 0
    this.render()
    this.poll()
  }
  toggleAsks() { this.asksOpen = !this.asksOpen; writeSession(KEY.asks, this.asksOpen ? '1' : '0'); this.render() }
  // Scroll to an agent's row (it is not opened: only a click on a row opens it); Agents finds the row (unfolding parents or Earlier agents) after paint.
  reveal(id: string) {
    this.revealing = id
    this.render()
  }
  secOpen = (key: string) => !this.secShut[key]
  toggleSec(key: string) {
    if (this.secShut[key]) delete this.secShut[key]
    else this.secShut[key] = true
    writeJSON('local', KEY.sec, this.secShut)
    this.render()
  }
  toggleHist() { this.histOpen = !this.histOpen; writeSession(KEY.hist, this.histOpen ? '1' : '0'); this.render() }
  private memSave() { writeJSON('session', KEY.memOpen, [...this.memOpen]); writeJSON('session', KEY.memMore, this.memMore) }
  toggleMem(id: string) { this.memOpen.has(id) ? this.memOpen.delete(id) : this.memOpen.add(id); this.memSave(); this.render() }
  toggleMemMore(which: string) { this.memMore[which] = !this.memMore[which]; this.memSave(); this.render() }
  setRing(s: Subscription) { if (s !== this.ring) { this.ring = s; writeJSON('local', KEY.ring, s); this.render() } }
  setPref(k: keyof Prefs, on: boolean) { this.prefs = { ...this.prefs, [k]: on }; writeJSON('local', KEY.prefs, this.prefs); this.render() }
  // Thumbs up/down: one vote each; the same thumb again removes it. Memory reloads right after.
  vote(d: { vsid: string; id: string; label: string; model?: string; kind: string; score: number }) {
    const sid = this.snap?.sessionId
    api.vote({ sessionId: d.vsid, id: d.id, label: d.label, model: d.model || undefined, kind: d.kind, score: d.score })
      .then(() => sid ? api.memory(sid) : null).then(m => { if (m && sid) { this.memory = { id: sid, ...m }; this.render() } }).catch(logOnce('vote'))
  }
}

// "All sessions": every open session at once, listed first in the menu.
function allSessionsRow(every: Session[]): Session {
  const open = every.filter(s => (s.isLive || s.orcaWorking) && !s.parentId)
  const sum = (k: keyof Session) => open.reduce((n, s) => n + (Number(s[k]) || 0), 0)
  return {
    id: 'all', title: 'All sessions', isLive: open.length > 0, working: sum('working'), totalUsd: sum('totalUsd'),
    weekPct: open.some(s => s.weekPct != null) ? open.reduce((n, s) => n + (s.weekPctAll ?? s.weekPct ?? 0), 0) : null,
    weekTokens: sum('weekTokens'), startedAt: Infinity, updatedAt: 0,
  }
}

export const deck = new Deck()
// Re-render on every change: your actions and every new piece of data.
export function useDeck() {
  useSyncExternalStore(deck.subscribe, deck.getVersion)
  return deck
}
// Re-render on your actions, and on data only when one of the values `watch` returns changed (by reference; polled
// data keeps its identity while it is unchanged, see lib/share.ts).
export function useDeckOn(watch: () => readonly unknown[]) {
  const last = useRef<{ ui: number; vals: readonly unknown[]; v: number } | null>(null)
  const get = () => {
    const vals = watch(), l = last.current
    if (l && l.ui === deck.ui && vals.length === l.vals.length && vals.every((x, i) => x === l.vals[i])) return l.v
    last.current = { ui: deck.ui, vals, v: (l?.v ?? 0) + 1 }
    return last.current.v
  }
  useSyncExternalStore(deck.subscribe, get)
  return deck
}
