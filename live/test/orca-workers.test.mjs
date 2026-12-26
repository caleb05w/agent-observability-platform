import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { setImmediate, setTimeout } from 'node:timers/promises'

const home = mkdtempSync(join(tmpdir(), 'deck-orca-'))
after(() => rmSync(home, { recursive: true, force: true }))
process.env.HOME = home
process.env.SUBAGENT_DECK_LIVE = join(home, 'live')
process.env.ORCA_USER_DATA_PATH = home
process.env.ORCA_CLI_COMMAND = join(home, 'orca')
const { createOrcaWorkerCache, orcaRunsBySession, readOrcaRuns } = await import('../lib/orca-workers.mjs')
const { requestedOrcaNames } = await import('../lib/orca-worker-names.mjs')
const { allSessions } = await import('../lib/all-view.mjs')
const { finishedAgents } = await import('../lib/finished-agents.mjs')
const { listSessions, readSessionFile } = await import('../lib/sessions.mjs')

const start = '2026-11-26 02:00:52'
const end = '2026-11-26T02:09:40.074Z'
const model = 'gpt-6.2-sol'
const launch = JSON.stringify({ launch: { effective: { agent: 'codex', model } } })
const handle = (sessionId, provider = 'claude') => ({ handle: { provider, sessionId } })

function stores(dispatchesPath = ':memory:', chatsPath = ':memory:') {
  const dispatches = new DatabaseSync(dispatchesPath)
  const chats = new DatabaseSync(chatsPath)
  dispatches.exec(`
    CREATE TABLE dispatch_contexts (id TEXT PRIMARY KEY, task_id TEXT, creator_orca_session_id TEXT, assignee_orca_session_id TEXT, completed_at TEXT, follow_up_of_dispatch_id TEXT);
    CREATE TABLE worker_dispatches (dispatch_id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, state TEXT, start_options TEXT);
    CREATE TABLE tasks (id TEXT PRIMARY KEY, display_name TEXT, task_title TEXT, spec TEXT);
  `)
  chats.exec('CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT)')
  return {
    dispatches, chats,
    worker(id, creator, { assignee = 'worker-chat', startedAt = start, endedAt = null, state = 'ready', label = 'Check the overview', taskTitle = label, previous = null, spec = taskTitle } = {}) {
      dispatches.prepare('INSERT INTO dispatch_contexts VALUES (?, ?, ?, ?, ?, ?)').run(id, `task-${id}`, creator, assignee, endedAt, previous)
      dispatches.prepare('INSERT INTO worker_dispatches VALUES (?, ?, ?, ?, ?)').run(id, startedAt, endedAt ?? startedAt, state, launch)
      dispatches.prepare('INSERT INTO tasks VALUES (?, ?, ?, ?)').run(`task-${id}`, label, taskTitle, spec)
    },
    chat(id, ...handles) {
      chats.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run(id, JSON.stringify({ providerHandleChain: handles }))
    },
    close() { chats.close(); dispatches.close() },
  }
}

function workerListRow(id, { outcome = 'in_progress', liveness = 'live', provider = { id: 'codex', model } } = {}) {
  return { dispatchId: id, taskId: `task-${id}`, projection: { role: 'worker', host: { kind: 'local' }, provider, outcome, liveness: { verdict: liveness } } }
}

function transcriptFor(id) {
  const directory = join(home, '.claude', 'projects', '-project')
  mkdirSync(directory, { recursive: true })
  return join(directory, `${id}.jsonl`)
}

function launchCall(sessionId, id, command) {
  return JSON.stringify({ sessionId, type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', id, input: { command } }] } }) + '\n'
}

function launchResult(sessionId, id, content, is_error = false) {
  return JSON.stringify({ sessionId, type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } }) + '\n'
}

test('pairs launch display names with their successful dispatch receipts', async () => {
  const sid = 'label-parent'
  const path = transcriptFor(sid)
  const start = 'orca orchestration worker-start'
  const receipt = id => JSON.stringify({ ok: true, result: { dispatchId: id } })
  const launch = (id, command) => launchCall(sid, id, command)
  const result = (id, content, error) => launchResult(sid, id, content, error)
  writeFileSync(path,
    launch('direct', `${start} --spec "mentions --display-name in the spec" --display-name "Sol: Overview names" | head -c 1500`) +
    result('unrelated', receipt('ctx_unrelated')) +
    result('direct', 'dispatchId=ctx_direct taskId=task_abc state=ready\nNext: Wait for the worker') +
    launch('batch', 'cd /project && for k in XB XC XD; do orca orchestration worker-start --display-name "Sol · discrepancies $k" --json | print_receipt; done') +
    result('batch', [{ type: 'text', text: 'XC True ctx_second None\nXB True ctx_first None\nXD False ctx_failed error\nXE True ctx_unknown None' }]) +
    launch('error', `${start} --display-name "Failed launch"`) + result('error', receipt('ctx_error'), true) +
    launch('mixed', `${start} --display-name First; ${start} --display-name Second`) + result('mixed', receipt('ctx_mixed')) +
    launch('dynamic', `${start} --display-name "$RANDOM"`) + result('dynamic', receipt('ctx_dynamic')) +
    launch('other-session', `${start} --display-name Wrong`) + launchResult('elsewhere', 'other-session', receipt('ctx_other')) +
    launch('pending', `${start} --display-name='Sol: Literal & quoted'`)
  )
  assert.deepEqual([...(await requestedOrcaNames(sid))], [
    ['ctx_direct', 'Sol: Overview names'],
    ['ctx_second', 'Sol · discrepancies XC'],
    ['ctx_first', 'Sol · discrepancies XB'],
  ])
  appendFileSync(path, result('pending', receipt('ctx_new')))
  assert.equal((await requestedOrcaNames(sid)).get('ctx_new'), 'Sol: Literal & quoted')
  appendFileSync(path, launch('conflict', `${start} --display-name Conflicting`) + result('conflict', receipt('ctx_new')))
  assert.equal((await requestedOrcaNames(sid)).get('ctx_new'), null)
})

test('uses only the recorded creator and requires exactly one Claude session id', () => {
  const db = stores()
  try {
    db.chat('orca-a', handle('claude-a'), handle('claude-a'))
    db.chat('orca-b', handle('claude-b'))
    db.chat('ambiguous', handle('claude-c'), handle('claude-d'))
    db.chat('codex', handle('codex-thread', 'codex'))
    db.worker('mine', 'orca-a')
    db.worker('same-label', 'orca-b')
    db.worker('ambiguous', 'ambiguous')
    db.worker('codex', 'codex')
    db.worker('unmatched', 'missing-chat')
    db.worker('self', 'orca-a', { assignee: 'orca-a' })
    db.worker('unknown', 'orca-a')
    db.worker('finished', 'orca-a', { endedAt: end, state: 'succeeded' })
    const workers = ['mine', 'same-label', 'ambiguous', 'codex', 'unmatched', 'self', 'missing-dispatch'].map(id => workerListRow(id))
    workers.push(workerListRow('mine'), workerListRow('unknown', { liveness: 'unverifiable' }))
    workers.push(workerListRow('finished', { outcome: 'succeeded', provider: null }))
    const { bySession: rows } = readOrcaRuns(db.dispatches, db.chats, workers)

    assert.deepEqual([...rows.keys()], ['claude-a', 'claude-b'])
    assert.deepEqual(rows.get('claude-a'), [
      { id: 'orca:mine', source: 'orca', type: 'delegated', agent: 'codex', model, label: 'Check the overview', now: 'running', startedAt: Date.parse('2026-11-26T02:00:52Z'), endedAt: undefined, costKnown: false },
      { id: 'orca:finished', source: 'orca', type: 'delegated', agent: 'codex', model, label: 'Check the overview', now: 'done', startedAt: Date.parse('2026-11-26T02:00:52Z'), endedAt: Date.parse(end), costKnown: false },
    ])
    assert.deepEqual(rows.get('claude-b').map(r => r.id), ['orca:same-label'])
  } finally { db.close() }
})

test('answers immediately and shares one in-flight Orca lookup across polls', async () => {
  let calls = 0, clock = 1, resolve, reject
  const read = createOrcaWorkerCache(() => {
    calls++
    return new Promise((yes, no) => { resolve = yes; reject = no })
  }, () => clock)
  assert.equal(read().size, 0)
  assert.equal(read().size, 0)
  await setImmediate()
  assert.equal(calls, 1)
  const rows = new Map([['claude-a', [{ id: 'orca:mine' }]]])
  resolve(rows)
  await setImmediate()
  clock += 3999
  assert.equal(read(), rows)
  await setImmediate()
  assert.equal(calls, 1)
  clock++
  assert.equal(read(), rows)
  assert.equal(read(), rows)
  await setImmediate()
  assert.equal(calls, 2)
  reject(new Error('Orca stopped'))
  await setImmediate()
  assert.equal(read().size, 0)
})

test('shows Orca work under idle coordinators and includes a finished worker in history', async () => {
  const sessionsDir = join(process.env.SUBAGENT_DECK_LIVE, 'sessions')
  mkdirSync(sessionsDir, { recursive: true })
  const db = stores(join(home, 'orchestration.db'), join(home, 'agent-session-domain.db'))
  const now = Date.now()
  const startedAt = new Date(now - 60_000).toISOString()
  db.chat('orca-a', handle('live-a'))
  db.chat('orca-b', handle('live-b'))
  db.worker('ctx_one', 'orca-a', { startedAt })
  db.worker('ctx_followup', 'orca-a', { startedAt, previous: 'ctx_one', label: 'New messages' })
  db.worker('ctx_two', 'orca-b', { startedAt, label: 'Stored display name', taskTitle: 'Generated task title' })
  db.worker('earlier', 'orca-a', { startedAt, endedAt: new Date(now - 10_000).toISOString(), state: 'succeeded' })
  db.close()
  for (const id of ['live-a', 'live-b']) {
    const path = join(sessionsDir, `${id}.json`)
    writeFileSync(path, JSON.stringify({ sessionId: id, project: 'Same folder', runs: [{ id: 'main', startedAt: now - 120_000, now: 'done' }] }))
    if (id === 'live-b') utimesSync(path, new Date(now - 172_800_000), new Date(now - 172_800_000))
    const dispatchId = id === 'live-a' ? 'ctx_one' : 'ctx_two'
    writeFileSync(transcriptFor(id), launchCall(id, 'launch', 'orca orchestration worker-start --display-name "Requested name" --json') +
      launchResult(id, 'launch', JSON.stringify({ ok: true, result: { dispatchId } })))
  }
  const workers = [workerListRow('ctx_followup'), workerListRow('ctx_two'), workerListRow('earlier', { outcome: 'succeeded' })]
  const receipt = JSON.stringify({ ok: true, result: { scope: { source: 'all' }, workers } })
  writeFileSync(process.env.ORCA_CLI_COMMAND, `#!${process.execPath}\nconsole.log(${JSON.stringify(receipt)})\n`, { mode: 0o700 })

  for (let attempt = 0; attempt < 100 && !orcaRunsBySession().size; attempt++) await setTimeout(20)
  const rows = listSessions()
  assert.equal(rows.find(r => r.id === 'live-a').working, 1)
  assert.equal(rows.find(r => r.id === 'live-b').working, 1)
  assert.equal(readSessionFile('live-a').runs.find(r => r.id === 'orca:earlier').now, 'done')
  const snapshot = allSessions()
  for (const [id, worker, label] of [['live-a', 'ctx_followup', 'Requested name'], ['live-b', 'ctx_two', 'Stored display name']]) {
    const run = snapshot.runs.find(r => r.id === `${id}:orca:${worker}`)
    assert.equal(run?.parentId, `${id}:main`)
    assert.equal(run.now, 'running')
    assert.equal(run.label, label)
  }
  assert.deepEqual(finishedAgents().map(r => r.id), ['live-a:orca:earlier'])
  assert.equal(finishedAgents()[0].label, 'Check the overview')
})

test('with no worker running, Orca is asked again only when its stores changed, or once a minute', async () => {
  let clock = 0, calls = 0, changed = false, result = new Map()
  const read = createOrcaWorkerCache(() => { calls++; return result }, () => clock, { storesChanged: () => changed })
  read()
  await setImmediate()
  assert.equal(calls, 1)
  for (clock = 4000; clock < 60_000; clock += 4000) { read(); await setImmediate() }
  assert.equal(calls, 1, 'Orca closed or idle: not asked every 4 s')
  changed = true
  read()
  await setImmediate()
  assert.equal(calls, 2, 'a new dispatch was written: asked at once')
  changed = false
  result = new Map([['claude-a', [{ id: 'orca:w', now: 'running' }]]])
  clock += 4000
  read()
  await setImmediate()
  assert.equal(calls, 2)
  clock += 60_000
  read()
  await setImmediate()
  assert.equal(calls, 3, 'asked again a minute later')
  clock += 4000
  read()
  await setImmediate()
  assert.equal(calls, 4, 'a worker is running: asked every 4 s')
})
