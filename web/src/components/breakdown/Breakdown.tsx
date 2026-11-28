// An opened agent: heading (only when it says more than the row's own title), its current request(s) or checklist,
// and the handed-back result. Everything else sits under "More details", closed until you click it (remembered for
// this page load): the facts grid, the lanes timeline, past requests, the prompt, then the actions (View details,
// Remove, thumbs). Every fold in the panel is the same chevron line (.d-fold); the panel's left edge is the row's
// model column and its right edge the row's Cost column (see breakdown.css).
import { useLayoutEffect, useRef, useState, useEffect } from 'react'
import { useDeck } from '../../data/store'
import { Thumbs } from '../common'
import { Icon } from '../../icons/Icon'
import { Appear } from '../motion'
import { AskList } from './AskList'
import { dur, tok, clock } from '../../lib/format'
import { modelInfo } from '../../lib/models'
import { ENDED_BADLY, canRemove, effortOf, ctxPct, isMainRow, memId, listOf, runRef, shortOf } from '../../lib/agents'
import { Orchestration } from './Orchestration'
import type { Run } from '../../lib/types'
import { Checklist } from './Checklist'
import { Lanes } from './Lanes'
import { MdLite } from './MdLite'

// A clamped paragraph; "Show more" appears only when the text is cut off.
function Clamp({ id, className, children }: { id: string; className: string; children: React.ReactNode }) {
  const deck = useDeck()
  const all = deck.briefOpen.has(id)
  const p = useRef<HTMLParagraphElement>(null)
  const [cut, setCut] = useState(false)
  const measure = () => { const el = p.current; if (el && !all) setCut(el.scrollHeight > el.clientHeight + 1) }
  useLayoutEffect(measure)
  useEffect(() => { addEventListener('resize', measure); return () => removeEventListener('resize', measure) })
  return <>
    <p ref={p} className={className + (all ? ' all' : '')}>{children}</p>
    <button className="more" data-more={id} hidden={!all && !cut}>{all ? 'Show less' : 'Show more'}</button>
  </>
}

// The tree guide lines on the left, so the breakdown lines up under its row's title.
const LEAD_PAD_PX = 28
const LEAD_PAD_UNDER_KIDS_PX = 6

export function Breakdown({ r, depth, kidsOpen, end, after }: { r: Run; depth: number; kidsOpen: boolean; end: number; after?: React.ReactNode }) {
  const deck = useDeck()
  const brief = (r.brief ?? '').trim()
  // A main chat's latest reply isn't repeated in its panel (board #17).
  const result = r.now === 'done' && !isMainRow(r) ? String(r.result ?? '').trim() : ''
  const showBrief = !!brief && brief !== r.label
  const list = listOf(r)
  const promptOpen = deck.briefOpen.has(r.id + ':prompt')
  const eff = effortOf(r), mi = modelInfo(r.model)
  const pct = ctxPct(r)
  // Label over value, one cell each. Narrow panels hide the row's Tokens column, so the count shows here instead (.m-tok).
  const meta = ([
    // The row already shows the model when its short name is the whole name; then this cell only returns at the
    // narrowest width, where rows drop their model column (.m-mdl).
    ['Model', mi.full, mi.full === mi.name && r.type !== 'project' ? 'm-mdl' : undefined],
    ['Effort', eff],
    ['Started', r.startedAt && clock(r.startedAt)],
    [r.now !== 'done' ? 'Running for' : 'Ran for', r.startedAt && dur(end - r.startedAt)],
    ['Memory', pct != null && `${pct}% full`],
    ['Tokens', r.tokens ? tok(r.tokens) : '', 'm-tok'],
  ] as [string, string | false | 0 | undefined, string?][]).filter(m => m[1])
  // The heading is the agent's full title. It is left out when the row above already says it, or when the panel
  // opens with the agent's requests or checklist, which say it again (board #27, #30).
  const same = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()
  const heading = r.label && !same(r.label, shortOf(r)) && !list ? r.label : ''
  const runKey = deck.openKey(r.id), failed = r.now === 'done' && ENDED_BADLY.includes(r.attention ?? '')
  const moreKey = runKey + ':more', moreOpen = deck.askOpen.get(moreKey) ?? false
  const mem = r.type === 'triage' || r.type === 'project' ? null : memId(r)
  const removable = canRemove(r)
  const remove = (e: React.MouseEvent) => { e.stopPropagation(); const ref = runRef(r); deck.removeRun(ref.sessionId, ref.runId) }
  return (
    <div className="detail">
      <div className="d-lead" style={after ? { gridRow: '1 / span 5' } : undefined}>
        {Array.from({ length: depth }, (_, i) => <span key={i} className="g" />)}
        {kidsOpen ? <><span className="g" /><span className="pad" style={{ width: LEAD_PAD_UNDER_KIDS_PX }} /></> : <span className="pad" style={{ width: LEAD_PAD_PX }} />}
      </div>
      <div className="d-text">
        {heading && <h3>{heading}</h3>}
        {list && <Checklist list={list} runKey={runKey} runDone={r.now === 'done'} planDone={r.planDone} planNow={r.planNow} failed={failed} />}
        {result && <Clamp id={r.id + ':result'} className="brief res"><MdLite text={result} /></Clamp>}
        {isMainRow(r) && r.type !== 'project' && <Orchestration sessionId={runRef(r).sessionId} />}
        <button className="hist-h d-fold d-more" aria-expanded={moreOpen} onClick={() => deck.toggleAsk(moreKey, moreOpen)}>
          <span className="cv"><Icon name="chev" /></span>More details</button>
      </div>
      <Appear>{moreOpen && <div className="d-extra">
        {meta.length > 0 && <dl className="d-meta">{meta.map(([k, v, cls]) => <div key={k} className={cls}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        <Lanes r={r} end={end} />
        {list?.kind === 'asks' && <AskList part="past" asks={list.items} runKey={runKey} runDone={r.now === 'done'} failed={failed} />}
        {showBrief && <div className="d-sec">
          <button className="hist-h d-fold" aria-expanded={promptOpen} data-more={r.id + ':prompt'}><span className="cv"><Icon name="chev" /></span>Prompt</button>
          {promptOpen && <Clamp id={r.id} className="brief">{brief}</Clamp>}
        </div>}
        {(!!r.session || !!mem || removable) && <div className="d-act">
          {r.session && <button className="d-btn view" data-view={r.session}>View details</button>}
          {removable && <button className="d-btn" onClick={remove}>Remove</button>}
          {mem && <Thumbs a={{ id: mem.id, label: String(r.id).endsWith('main') ? 'Main conversation' : r.label ?? '', model: r.model, kind: mem.kind }} sessionId={mem.sid} />}
        </div>}
      </div>}</Appear>
      {/* All sessions: an orchestrator's own finished agents, folded, at the end of its breakdown. */}
      {after ? <div className="d-after">{after}</div> : null}
    </div>
  )
}
