// An agent's details as one flat card (board #51): avatar, title and "<model> · started <time>", Close; the current
// request with the step it is on (or, finished, what it handed back); its activity rows; the facts in two columns;
// then quiet links to its past requests and its prompt, and Remove for a helper that can be removed (#11).
// An orchestrator's card also holds its project's routes (#15, #16, #28) and, in All sessions, its earlier agents.
// The same card floats under a row on hover and opens in place when the row is clicked (#52, #53).
import { useDeck } from '../../data/store'
import { Logo, Title } from '../common'
import { AskList } from '../breakdown/AskList'
import { Lanes } from '../breakdown/Lanes'
import { MdLite } from '../breakdown/MdLite'
import { Orchestration } from '../breakdown/Orchestration'
import { StepRing } from '../agents/RowParts'
import { clock, dur } from '../../lib/format'
import { modelInfo } from '../../lib/models'
import { canRemove, ctxPct, effortOf, isMainRow, listOf, liveNow, plainName, runRef, shortOf } from '../../lib/agents'
import type { Run } from '../../lib/types'

export type CardProps = { r: Run; end: number; after?: React.ReactNode }

export function AgentCard({ r, end, after, onClose }: CardProps & { onClose: () => void }) {
  const deck = useDeck()
  const main = isMainRow(r)
  const working = r.now !== 'done'
  const title = shortOf(r)
  const mi = modelInfo(r.model)
  const sub = [mi.full, r.startedAt && 'started ' + clock(r.startedAt)].filter(Boolean).join(' · ')
  // The request: the latest unfinished one you sent (or the last one). Then the step it is on, or what it handed back.
  const list = listOf(r)
  const asks = list?.kind === 'asks' ? list.items : []
  const current = asks.filter(a => !a.finishedAt).at(-1) ?? asks.at(-1)
  const request = current?.title ?? ''
  const step = working && r.type !== 'project' ? liveNow(r) : ''
  const result = !working && !main ? String(r.result ?? '').trim() : ''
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
  const stop = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f() }
  return <div className="card" role="region" aria-label={title}>
    <div className="card-h">
      <Logo r={r} role />
      <span className="card-tt">
        <span className={'card-name' + (main ? ' main' : '')}>{plainName(r) ? title : <Title t={title} />}</span>
        {sub && <span className="card-sub">{sub}</span>}
      </span>
      <button className="card-close" onClick={stop(onClose)}>Close</button>
    </div>
    <div className="card-b">
      {(request || step || result) && <div className="card-req">
        {request && <p className="card-q">{request}</p>}
        {step && <p className="card-step">{step}</p>}
        {result && <p className="card-step res"><MdLite text={result} /></p>}
      </div>}
      <Lanes r={r} end={end} />
      {facts.length > 0 && <dl className="card-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {main && r.type !== 'project' && <Orchestration sessionId={runRef(r).sessionId} />}
      {(pastN > 0 || showPrompt || removable) && <div className="card-links">
        {pastN > 0 && <button aria-expanded={pastOpen} onClick={stop(() => deck.toggleAsk(pastKey, pastOpen))}>Past requests<em>{pastN}</em></button>}
        {showPrompt && <button aria-expanded={promptOpen} data-more={promptKey}>Prompt</button>}
        {removable && <button className="card-rm" onClick={stop(() => { const ref = runRef(r); deck.removeRun(ref.sessionId, ref.runId) })}>Remove</button>}
      </div>}
      {pastOpen && pastN > 0 && <AskList part="past" asks={asks} runKey={runKey} runDone={!working} failed={false} />}
      {promptOpen && showPrompt && <p className="card-prompt">{brief}</p>}
      {after ? <div className="card-after">{after}</div> : null}
    </div>
  </div>
}
