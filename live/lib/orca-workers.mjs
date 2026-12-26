// Orca reports worker liveness. Its read-only stores tie each dispatch to the Claude chat that started it.
import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { requestedOrcaNames } from './orca-worker-names.mjs'
import { promptTitle } from './orca-prompt-titles.mjs'
import { SECOND } from './time.mjs'

const exec = promisify(execFile)
const REFRESH_MS = 4 * SECOND
const IDLE_REFRESH_MS = 60 * SECOND // no worker running and Orca's stores unchanged (Orca closed, or idle)
const CLI_TIMEOUT_MS = 2 * SECOND
const DIR = process.env.ORCA_USER_DATA_PATH || join(homedir(), 'Library', 'Application Support', 'orca')
const MAC_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'
const FINISHED = new Set(['succeeded', 'failed', 'stopped', 'abandoned'])
const NO_WORKERS = new Map()

// Orca stores some timestamps as SQLite UTC text, without a zone suffix.
const timestamp = value => Date.parse(value?.replace(/^([\d-]+) ([\d:]+)$/, '$1T$2Z')) || undefined

export function readOrcaRuns(dispatches, chats, workers) {
  const workerFor = dispatches.prepare(`
    SELECT d.id, d.task_id AS task, d.follow_up_of_dispatch_id AS previous,
           d.creator_orca_session_id AS creator, d.assignee_orca_session_id AS assignee,
           w.created_at AS startedAt, d.completed_at AS endedAt, w.updated_at AS updatedAt, w.state,
           CASE WHEN json_valid(w.start_options) THEN json_extract(w.start_options, '$.launch.effective.agent') END AS agent,
           CASE WHEN json_valid(w.start_options) THEN json_extract(w.start_options, '$.launch.effective.model') END AS model,
           COALESCE(
             CASE WHEN json_valid(w.start_options) THEN NULLIF(trim(json_extract(w.start_options, '$.displayName')), '') END,
             CASE WHEN t.display_name IS NOT t.task_title THEN NULLIF(trim(t.display_name), '') END
           ) AS displayName,
           COALESCE(NULLIF(t.display_name, ''), t.task_title) AS label, t.spec AS spec
    FROM worker_dispatches w
    JOIN dispatch_contexts d ON d.id = w.dispatch_id
    JOIN tasks t ON t.id = d.task_id
    WHERE d.id = ?
  `)
  const claudeIdsFor = chats.prepare(`
    SELECT DISTINCT json_extract(link.value, '$.handle.sessionId') AS id
    FROM agent_session_records c, json_each(c.record_json, '$.providerHandleChain') link
    WHERE c.session_id = ? AND json_extract(link.value, '$.handle.provider') = 'claude'
      AND json_type(link.value, '$.handle.sessionId') = 'text'
  `)
  const parents = new Map()
  const unnamed = new Map()
  const bySession = new Map()
  const seen = new Set()
  for (const worker of workers) {
    const { dispatchId, taskId, projection } = worker
    if (!dispatchId || !taskId || projection?.role !== 'worker' || projection.host?.kind !== 'local') continue
    if (seen.has(dispatchId)) continue
    seen.add(dispatchId)
    const running = projection.outcome === 'in_progress' && projection.liveness?.verdict === 'live'
    const finished = FINISHED.has(projection.outcome)
    if (!running && !finished) continue

    const record = workerFor.get(dispatchId)
    if (record?.task !== taskId || !record.creator || record.creator === record.assignee) continue
    if (!parents.has(record.creator)) {
      const ids = claudeIdsFor.all(record.creator)
      const id = ids.length === 1 ? ids[0].id : null
      parents.set(record.creator, id && /^[\w-]+$/.test(id) ? id : null)
    }
    const sessionId = parents.get(record.creator)
    const startedAt = timestamp(record.startedAt)
    const endedAt = finished ? timestamp(record.endedAt) ?? (FINISHED.has(record.state) ? timestamp(record.updatedAt) : undefined) : undefined
    // A report may settle the worker between the CLI and database reads. Pick it up on the next refresh.
    if (!sessionId || !startedAt || (running && (record.endedAt || FINISHED.has(record.state))) || (finished && !endedAt)) continue
    const agent = projection.provider?.id ?? record.agent ?? undefined
    const model = projection.provider?.model ?? record.model ?? undefined
    const named = record.displayName || record.label?.trim()
    // A "Read and follow <prompt file>" title is replaced by the task that file names (board #20).
    const fromPrompt = /^\s*read and follow\s/i.test(named ?? '') ? promptTitle(record.id, record.spec) : null
    const run = {
      id: `orca:${dispatchId}`, source: 'orca', type: 'delegated', agent, model,
      label: fromPrompt || named || model || agent || 'Worker',
      now: running ? 'running' : 'done', startedAt, endedAt, costKnown: false,
    }
    if (!bySession.has(sessionId)) bySession.set(sessionId, [])
    bySession.get(sessionId).push(run)
    if (!record.displayName && !fromPrompt) {
      if (!unnamed.has(sessionId)) unnamed.set(sessionId, [])
      unnamed.get(sessionId).push({ run, sources: nameSources(workerFor, record) })
    }
  }
  return { bySession, unnamed }
}

// Follow-ups get a new dispatch and task title, but Orca records which worker they continue.
function nameSources(workerFor, record) {
  const sources = new Map()
  for (let source = record; source?.creator === record.creator && !sources.has(source.id); source = workerFor.get(source.previous)) {
    sources.set(source.id, source.displayName)
    if (source.displayName || !source.previous) break
  }
  return sources
}

async function workerList() {
  const cli = process.env.ORCA_CLI_COMMAND || (process.platform === 'darwin' ? (existsSync(MAC_CLI) ? MAC_CLI : 'orca') : 'orca-ide')
  const env = { ...process.env }
  delete env.ORCA_TERMINAL_HANDLE
  delete env.ORCA_AGENT_SESSION_ID
  const workers = []
  const deadline = Date.now() + CLI_TIMEOUT_MS
  const cursors = new Set()
  let cursor
  do {
    const timeout = deadline - Date.now()
    if (timeout <= 0 || cursors.has(cursor)) throw new Error('Incomplete Orca worker list')
    cursors.add(cursor)
    const args = ['orchestration', 'worker-list', '--environment', 'local', '--json', '--full']
    if (cursor) args.push('--cursor', cursor)
    const { stdout } = await exec(cli, args, { env, timeout, killSignal: 'SIGKILL', maxBuffer: 2 << 20 })
    const { ok, result } = JSON.parse(stdout)
    if (!ok || result?.scope?.source !== 'all' || !Array.isArray(result.workers)) throw new Error('Invalid Orca worker list')
    workers.push(...result.workers)
    cursor = result.nextCursor
  } while (cursor)
  return workers
}

async function loadWorkers() {
  const dispatchPath = join(DIR, 'orchestration.db')
  const chatsPath = join(DIR, 'agent-session-domain.db')
  const sqlite = process.getBuiltinModule?.('node:sqlite')
  if (!sqlite || !existsSync(dispatchPath) || !existsSync(chatsPath)) return NO_WORKERS
  const workers = await workerList()
  if (!workers.length) return NO_WORKERS
  let dispatches, chats, snapshot
  try {
    dispatches = new sqlite.DatabaseSync(dispatchPath, { readOnly: true, timeout: 0 })
    chats = new sqlite.DatabaseSync(chatsPath, { readOnly: true, timeout: 0 })
    snapshot = readOrcaRuns(dispatches, chats, workers)
  } finally {
    chats?.close()
    dispatches?.close()
  }
  for (const [sessionId, runs] of snapshot.unnamed) {
    const names = await requestedOrcaNames(sessionId)
    for (const { run, sources } of runs) {
      for (const [id, stored] of sources) {
        const name = stored || names?.get(id)
        if (!name) continue
        run.label = name
        break
      }
    }
  }
  return snapshot.bySession.size ? snapshot.bySession : NO_WORKERS
}

// Return the last complete snapshot immediately, even while Orca is starting, offline, or slow.
// Asking Orca means running its command line. While a worker runs it is asked every REFRESH_MS. Otherwise only
// once `storesChanged()` says Orca wrote to its stores (a new dispatch), or every IDLE_REFRESH_MS: with Orca closed
// or idle nothing changes, and it is not run every few seconds for nothing.
export function createOrcaWorkerCache(load, now = Date.now, { storesChanged = () => true } = {}) {
  let rows = NO_WORKERS, pending = false, refreshAt = -Infinity, idleUntil = -Infinity
  const running = () => [...rows.values()].some(runs => runs.some(r => r.now === 'running'))
  return () => {
    if (!pending && now() >= refreshAt && (running() || now() >= idleUntil || storesChanged())) {
      pending = true
      Promise.resolve().then(load).then(result => {
        if (!isDeepStrictEqual(rows, result)) rows = result
      }, () => { rows = NO_WORKERS }).finally(() => {
        refreshAt = now() + REFRESH_MS
        idleUntil = now() + IDLE_REFRESH_MS
        pending = false
      })
    } else if (!pending && now() >= refreshAt) refreshAt = now() + REFRESH_MS // stores checked: look again then
    return rows
  }
}

// Orca's stores' files (and their write-ahead logs): any write to them changes this.
let storesSig = null
function orcaStoresChanged() {
  let sig = ''
  for (const name of ['orchestration.db', 'orchestration.db-wal', 'agent-session-domain.db', 'agent-session-domain.db-wal']) {
    try { const st = statSync(join(DIR, name)); sig += `${name}:${st.mtimeMs}:${st.size};` } catch {}
  }
  const changed = sig !== storesSig
  storesSig = sig
  return changed
}

export const orcaRunsBySession = createOrcaWorkerCache(loadWorkers, Date.now, { storesChanged: orcaStoresChanged })
