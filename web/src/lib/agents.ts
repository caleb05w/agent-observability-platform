// Small rules about one agent: its state, name, ids, steps and checklist. Shared by every area that shows agents.
import { deck } from '../data/store'
import type { Run } from './types'
import { cleanMsg, DAY, MINUTE } from './format'
import { localId } from './ids'

// Kinds of work, in lane order. Each has a colour token (--a-<act>) and an icon of the same name.
export const ACTS = ['thinking', 'designing', 'checking', 'researching', 'building', 'running', 'delegating', 'asking'] as const
export const VERB: Record<string, string> = { thinking: 'Thinking', researching: 'Researching', designing: 'Designing', checking: 'Checking', building: 'Building', running: 'Commands', delegating: 'Handing off', asking: 'Waiting on you' }
export const ATTN: Record<string, string> = { waiting: 'Waiting for you', failed: 'Failed', stopped: 'Stopped', error: 'Hit an error' }
// Attention states that mean it ended without finishing: its open checklist items show as failed.
export const ENDED_BADLY = ['failed', 'stopped', 'error']
export const needsYou = (r: Run) => !!ATTN[r.attention ?? '']
// A finished agent that stopped, failed or errored: you can mark it resolved.
export const canResolve = (r: Run) => r.now === 'done' && ENDED_BADLY.includes(r.attention ?? '')
// Not done, yet nothing new for this long: it died without its end being recorded (e.g. interrupted mid-thought).
const STUCK_MS = 30 * MINUTE
export const isStuck = (r: Run) => r.now !== 'done' && Date.now() - Math.max(lastActivity(r), Number(r.nowAt) || 0) > STUCK_MS
// A helper that isn't working (finished, stopped, failed or stuck) can be removed from the dashboard. Never a main chat.
export const canRemove = (r: Run) => !isMainRow(r) && r.type !== 'project' && r.type !== 'triage' && !String(r.id).includes(':helper:') && (r.now === 'done' || isStuck(r))
// The session and run id the server knows a row by (All sessions prefixes ids with "<session>:").
export const runRef = (r: Run) => ({ sessionId: r.sessionOf ?? deck.snap?.sessionId ?? '', runId: localId(r) })

// Words the mod uses for an activity state. They are never shown as "what it is doing".
const STATE_WORDS = new Set<string>([...ACTS, 'done', 'pending', 'working', 'idle'])
export const isStateWord = (w: string) => STATE_WORDS.has(w)

type Named = { id: string; label?: string; kind?: string; type?: string; source?: string; sessionOf?: string; short?: string }
export const isMainRow = (r: Named) => r.id === 'main' || String(r.id).endsWith(':main') || String(r.id).startsWith('main:') || r.kind === 'main'

// Queued: it exists but hasn't started working yet. A mod run still "pending", a T3 task whose session isn't there
// or hasn't done anything, or any run not done with no activity and no tokens yet. Main conversations and projects never queue.
export const isQueued = (r: Run) => {
  if (r.now === 'done' || isMainRow(r) || r.type === 'project' || r.type === 'triage') return false
  if (r.status === 'pending') return true
  if (r.type === 'delegated') return r.source !== 'orca' && (!r.session || !!r.queued)
  return !(r.segments ?? []).some(s => s.end > s.start) && !r.tokens
}
export const isWorking = (r: Run) => r.now !== 'done' && !isQueued(r)

// What the agent says it is doing (or last did), in a few words, from the mod's `progress` tool.
// The words are in `nowText`, or in `now` when it isn't a state word.
export function liveNow(r: Run): string {
  if (isQueued(r)) return ''
  const t = typeof r.nowText === 'string' ? r.nowText : typeof r.now === 'string' && !isStateWord(r.now) ? r.now : ''
  return t.replace(/\s+/g, ' ').trim()
}

// The end of its last stretch of work (or its start, if it has none).
export const lastActivity = (r: Run) => Math.max(r.startedAt ?? 0, ...(r.segments ?? []).map(s => s.end))
export const finishedAt = (r: Run) => Number(r.endedAt) || Math.max(Number(r.startedAt) || 0, ...(r.segments ?? []).map(s => s.end))
// Finished in the last day. Older agents are not sent to the mod for titles, grades or done lists (each costs a Haiku call).
export const isRecent = (r: { endedAt?: number; startedAt?: number }) => Date.now() - (Number(r.endedAt) || Number(r.startedAt) || 0) < DAY

// A subagent with no effort of its own runs at the main conversation's.
export const effortOf = (r: Run) => r.effort ?? (r.past || r.type === 'triage' ? null : (deck.snap?.runs ?? []).find(x => x.id === 'main')?.effort)
export const ctxPct = (r: Run) => r.context && r.context.window > 0 ? Math.round(r.context.used / r.context.window * 100) : null

// A main conversation's to-do list or reported steps count only when they changed after your latest message;
// older ones belong to an earlier request.
const lastAskAt = (r: Run) => Number(r.lastAskAt ?? (deck.snap?.sessionId !== 'all' ? deck.snap?.lastAsk?.at : 0)) || 0
const freshTasks = (r: Run) => !isMainRow(r) || (Number(r.tasksAt) || 0) > lastAskAt(r)
const freshPlan = (r: Run) => !isMainRow(r) || (Number(r.nowAt) || 0) > lastAskAt(r)

// Steps for the row's ring: its own to-do list, else the steps it reported with the progress tool (never Haiku's guess).
// A main conversation that lists your requests (see listOf) counts finished requests, not their steps.
// Its reply ending marks a request finished; one with steps still open (a helper may still be on it) doesn't count yet.
// Any other agent counts the steps of its latest request (a helper usually has just one request).
const askDone = (a: NonNullable<Run['asks']>[number]) => !!a.finishedAt && (a.steps ?? []).every((_, i) => (a.done ?? []).includes(i))
export function stepsOf(r: Run): { x: number; y: number } | null {
  if (r.asks?.length && isMainRow(r) && listOf(r)?.kind === 'asks') return { x: r.asks.filter(askDone).length, y: r.asks.length }
  const latest = !isMainRow(r) ? r.asks?.[r.asks.length - 1] : undefined
  if (latest?.steps?.length) {
    const y = latest.steps.length
    return { x: new Set((latest.done ?? []).filter(i => i >= 0 && i < y)).size, y }
  }
  if (r.tasks?.length && !freshTasks(r)) return r.planSource === 'agent' && r.plan?.length && freshPlan(r) ? stepsOf({ ...r, tasks: [] }) : null
  if (r.planSource === 'agent' && r.plan?.length && !freshPlan(r)) return r.tasks?.length ? stepsOf({ ...r, planSource: undefined }) : null
  if (r.tasks?.length) return { x: r.tasks.filter(t => t.status === 'done').length, y: r.tasks.length }
  if (r.planSource === 'agent' && r.plan?.length) {
    const y = r.plan.length
    return { x: new Set((r.planDone ?? []).filter(i => i >= 0 && i < y)).size, y }
  }
  return null
}

// What an opened agent's list shows, in this order: its real to-do list, else what it finished (done agents),
// else the steps it is expected to take (never for main conversations, where the guess can be wrong), else nothing.
// A finished agent's plan shows only if the agent reported it itself: Haiku's guessed steps never tick, so after the
// agent finished they would only look undone.
export type AgentList = { kind: 'tasks'; items: NonNullable<Run['tasks']> } | { kind: 'done' | 'plan'; items: string[] }
  | { kind: 'asks'; items: NonNullable<Run['asks']> }
  | { kind: 'jobs'; items: NonNullable<Run['triageJobs']> } | null
export function listOf(r: Run): AgentList {
  // The background helper: the jobs it has done, newest first.
  if (r.type === 'triage' || r.id === 'triage') return r.triageJobs?.length ? { kind: 'jobs', items: [...r.triageJobs].reverse() } : null
  // Your requests, each with the steps the agent took for it (agents that report them; older ones fall through).
  // Requests with no steps at all while the agent has a flat list: show the flat list rather than hide its steps.
  // A main conversation never shows Haiku's guessed plan (below), so a guessed plan doesn't hide its requests either:
  // its ring keeps counting them (board #8, #72).
  const ownPlan = !!r.plan?.length && (r.planSource === 'agent' || !isMainRow(r))
  if (r.asks?.length && (r.asks.some(a => a.steps?.length) || !(ownPlan || r.tasks?.length))) return { kind: 'asks', items: r.asks }
  // A main conversation: only steps from its current request (see freshTasks), never an old finished list.
  if (isMainRow(r)) {
    if (r.tasks?.length && freshTasks(r)) return { kind: 'tasks', items: r.tasks }
    if (r.planSource === 'agent' && r.plan?.length && freshPlan(r)) return { kind: 'plan', items: r.plan }
    return null
  }
  if (r.tasks?.length) return { kind: 'tasks', items: r.tasks }
  const saved = deck.done?.[r.id] ?? deck.done?.[titleKey(r)]
  const done = r.done?.length ? r.done : Array.isArray(saved) ? saved : saved?.items
  if (r.now === 'done' && done?.length) return { kind: 'done', items: done }
  if (r.plan?.length && (r.now !== 'done' || r.planSource === 'agent')) return { kind: 'plan', items: r.plan }
  return null
}

// The request an agent's card leads with: the latest unfinished one you sent, else the last one.
export function currentAsk(r: Run) {
  const list = listOf(r)
  const asks = list?.kind === 'asks' ? list.items : []
  return { asks, current: asks.filter(a => !a.finishedAt).at(-1) ?? asks.at(-1) }
}
// What an orchestrator row shows after its name (board #81): the card's top line (request, else the step it is on)
// while it works; nothing when idle.
export function workingOn(r: Run): string {
  if (r.now === 'done' || r.type === 'project') return ''
  return currentAsk(r).current?.title || liveNow(r)
}

// The key the mod keeps an agent's short title under.
export const titleKey = (r: Named) => {
  if (isMainRow(r) && !String(r.id).startsWith('main:')) return `main:${r.sessionOf ?? deck.snap?.sessionId ?? ''}`
  if (r.kind === 'delegated') return String(r.id) // project memory already keys T3 tasks as "task:<title>"
  if (r.type === 'delegated') return `task:${r.label}`
  return localId(r)
}
// Main conversations, projects and the background helper keep their own name as plain text; agents get a
// two-tone short title ("Build: timeline lanes UI") from the mod.
export const plainName = (r: Named) => r.type === 'project' || r.type === 'triage' || r.source === 'orca' || isMainRow(r)
export const shortOf = (r: Named): string => plainName(r) ? cleanMsg(r.label) : r.short || deck.titles?.[titleKey(r)] || cleanMsg(r.label)
// A helper's role from its title's action word ("Design: stage ring icons" → design), as the icon and colour token
// of its avatar badge. Roles that match a kind of work use that work's icon (the opened panel's lanes); the rest
// have their own. Main chats, folders, the background helper and titles with no role word have none.
const ROLES: Record<string, { icon: string; c: string }> = {
  design: { icon: 'designing', c: 'var(--a-designing)' }, paper: { icon: 'designing', c: 'var(--a-designing)' },
  build: { icon: 'building', c: 'var(--a-building)' }, fix: { icon: 'building', c: 'var(--a-building)' }, app: { icon: 'building', c: 'var(--a-building)' },
  check: { icon: 'checking', c: 'var(--a-checking)' }, review: { icon: 'checking', c: 'var(--a-checking)' }, grade: { icon: 'checking', c: 'var(--a-checking)' },
  research: { icon: 'researching', c: 'var(--a-researching)' },
  plan: { icon: 'thinking', c: 'var(--a-thinking)' },
  write: { icon: 'r_write', c: 'var(--fg2)' }, sort: { icon: 'r_sort', c: 'var(--fg2)' }, cleanup: { icon: 'r_cleanup', c: 'var(--fg2)' },
}
// Other words for a role: audits, tests and QA are checks (board #61).
const ROLE_ALIASES: Record<string, string> = { qa: 'check', audit: 'check', verify: 'check', test: 'check' }
// The role key a word names, also in its plural or -ing form ("fixes", "audits", "auditing", "verifies"), or null.
function roleKey(word: string): string | null {
  for (const w of [word, word.replace(/e?s$/, ''), word.replace(/ies$/, 'y'), word.replace(/ing$/, ''), word.replace(/ying$/, 'y')]) {
    const k = ROLE_ALIASES[w] ?? (Object.hasOwn(ROLES, w) ? w : null)
    if (k) return k
  }
  return null
}
// The role a word names ("App", "Paper", "QA", "fixes"), for a routes lane with no live owner (board #19).
export function roleOfWord(text: string): { name: string; icon: string; c: string } | null {
  for (const w of String(text).toLowerCase().match(/[a-z]+/g) ?? []) {
    const k = roleKey(w)
    if (k) return { name: k, ...ROLES[k] }
  }
  return null
}
export function roleOf(r: Named): { name: string; icon: string; c: string } | null {
  if (r.type === 'project' || r.type === 'triage' || isMainRow(r)) return null
  const title = shortOf(r)
  const m = /^(\w+):/.exec(title)
  const lead = m && roleKey(m[1].toLowerCase())
  if (lead) return { name: m![1], ...ROLES[lead] }
  // No leading role word: the first known role word anywhere in the title, as a whole word ("Fable design pass" →
  // Design). A title with no role word gets no badge; nothing is guessed (board #23).
  for (const w of title.toLowerCase().match(/[a-z]+/g) ?? []) { const k = roleKey(w); if (k) return { name: w[0].toUpperCase() + w.slice(1), ...ROLES[k] } }
  return null
}
export type TitleItem = Named & { brief?: string; endedAt?: number; startedAt?: number }

// The id the project memory knows an agent by.
export function memId(r: Run) {
  const sid = r.sessionOf ?? deck.snap?.sessionId ?? ''
  const raw = localId(r)
  if (raw === 'main') return { id: `main:${sid}`, kind: 'main', sid }
  if (r.type === 'delegated' && r.source !== 'orca') return { id: `task:${r.label}`, kind: 'delegated', sid }
  return { id: raw, kind: 'subagent', sid }
}
