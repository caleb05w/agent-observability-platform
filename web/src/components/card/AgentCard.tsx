// An agent's details as one flat card (board #51, #57, #58). It does not repeat its row (no avatar, title, model or
// Close): it starts with what the agent is doing now (your request, the step it is on, or what it handed back) and
// "started <time>" in grey top right (#69); then its activity rows; then one "More details" fold (closed) holding the facts in two
// columns, the quiet links to its past requests and prompt, and Remove for a helper that can be removed (#11).
// An orchestrator's card also holds its project's routes (#15, #16, #28) and, in All sessions, its earlier agents.
// The same content floats under a row on hover as a card, and opens in place as a nested section (no card look, #71)
// when the row is clicked; Esc or a second click on the row closes it (#52, #53).
import { useDeck } from '../../data/store'
import { Icon } from '../../icons/Icon'
import { Appear } from '../motion'
import { AskList } from '../breakdown/AskList'
import { Lanes } from '../breakdown/Lanes'
import { MdLite } from '../breakdown/MdLite'
import { Orchestration } from '../breakdown/Orchestration'
import { StepRing } from '../agents/RowParts'
import { clock, dur } from '../../lib/format'
import { canRemove, ctxPct, currentAsk, effortOf, isMainRow, liveNow, runRef } from '../../lib/agents'
import type { Run } from '../../lib/types'

export type CardProps = { r: Run; end: number; after?: React.ReactNode; nested?: boolean }

export function AgentCard({ r, end, after, nested }: CardProps) {
  const deck = useDeck()
  const main = isMainRow(r)
  const working = r.now !== 'done'
  // The request: the latest unfinished one you sent (or the last one). Then the step it is on, or what it handed back.
  const { asks, current } = currentAsk(r)
  const request = current?.title ?? ''
  const step = working && r.type !== 'project' ? liveNow(r) : ''
  const result = !working && !main ? String(r.result ?? '').trim() : ''
  // When the work on the first line started: the request's own time (as the Tasks list shows it), else the agent's
  // start. A main conversation's start is the session's, often hours before the request it is on now (#69).
  const startAt = current?.at ?? r.startedAt
  const started = startAt ? 'started ' + clock(startAt) : ''
  const runKey = deck.openKey(r.id)
  const pastKey = `${runKey}:ask:past`, pastOpen = deck.askOpen.get(pastKey) ?? false
  const pastN = current ? asks.length - 1 : 0
  const brief = (r.brief ?? '').trim()
  const promptKey = r.id + ':prompt', promptOpen = deck.briefOpen.has(promptKey)
  const showPrompt = !!brief && brief !== r.label
  const pct = ctxPct(r), eff = effortOf(r)
  const facts = ([
    ['Effort', eff],
    [working ? 'Running for' : 'Ran for', r.startedAt && dur(end - r.startedAt)],
    ['Memory', pct != null && `${pct}% full`],
    ['Steps', r.type !== 'project' && <StepRing r={r} />],
  ] as [string, React.ReactNode][]).filter(f => f[1])
  const removable = canRemove(r)
  const moreKey = runKey + ':more', moreOpen = deck.askOpen.get(moreKey) ?? false
  const stop = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f() }
  return <div className={nested ? 'card nested' : 'card'} role="region" aria-label={request || step || started || 'Details'}>
    {/* One header line: the title, "started <time>" top right (#69); the status under it. */}
    <div className="card-req">
      {request && <p className="card-q">{request}</p>}
      {request && started && <span className="card-sub">{started}</span>}
      {step && <p className={request ? 'card-step' : 'card-q'}>{step}</p>}
      {!request && step && started && <span className="card-sub">{started}</span>}
      {result && <p className={request || step ? 'card-step res' : 'card-q res'}><MdLite text={result} /></p>}
      {!request && !step && started && <span className="card-sub">{started}</span>}
    </div>
    <Lanes r={r} end={end} />
    {main && r.type !== 'project' && <Orchestration sessionId={runRef(r).sessionId} />}
    {(facts.length > 0 || pastN > 0 || showPrompt || removable) && <button className="hist-h card-more" aria-expanded={moreOpen}
      onClick={stop(() => deck.toggleAsk(moreKey, moreOpen))}><span className="cv"><Icon name="chev" /></span>More details</button>}
    <Appear>{moreOpen && <div className="card-extra">
      {facts.length > 0 && <dl className="card-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {(pastN > 0 || showPrompt || removable) && <div className="card-links">
        {pastN > 0 && <button aria-expanded={pastOpen} onClick={stop(() => deck.toggleAsk(pastKey, pastOpen))}>Past requests<em>{pastN}</em></button>}
        {showPrompt && <button aria-expanded={promptOpen} data-more={promptKey}>Prompt</button>}
        {removable && <button className="card-rm" onClick={stop(() => { const ref = runRef(r); deck.removeRun(ref.sessionId, ref.runId) })}>Remove</button>}
      </div>}
      {pastOpen && pastN > 0 && <AskList part="past" asks={asks} runKey={runKey} runDone={!working} failed={false} />}
      {promptOpen && showPrompt && <p className="card-prompt">{brief}</p>}
    </div>}</Appear>
    {after ? <div className="card-after">{after}</div> : null}
  </div>
}
