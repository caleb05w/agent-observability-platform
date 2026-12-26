// Builders for the keyed row lists. They return flat arrays of <Fold>s (a row, then its pinned card when it has one),
// not components, because <Rows> animates only its direct children. Each builder also files every row's card props
// under its id (cards), so the floating hover card can show the same card.
import { deck } from '../../data/store'
import { Logo, ModelName, Name, Marks } from '../common'
import { AgentCard, type CardProps } from '../card/AgentCard'
import { useLayoutEffect, useRef } from 'react'
import { EASE, Fold } from '../motion'
import { Count, Prog, RowAction, RowShell, SPIN_FRAC, StepRing, TitleNote } from './RowParts'
import { Gut, STEP, TrunkOn } from './Gut'
import { hover } from './hover'
import { Ring } from '../Ring'
import { usd, tok, clock } from '../../lib/format'
import { isMainRow, isQueued, lastActivity, roleOf } from '../../lib/agents'
import type { Model, Visible } from '../../lib/tree'
import type { Chat, Run } from '../../lib/types'

const detailKey = (key: string) => key + '\u0000detail'
const plainLead = (r: Run) => <div className="lead"><Logo r={r} role /></div>
const costOf = (r: Run) => r.costKnown === false ? '—' : usd(r.usd ?? 0)

// Every row's card, by row id, with the list it sits in (a hover card shows inside that list).
export const cards = new Map<string, CardProps & { list: string }>()

// A card pinned under its row, in place: it pushes the rows below down (board #53). In the map it sits in from the
// line (its avatar on the helpers' avatar column), and the block's line carries on past it when rows follow.
function Pinned({ p, inset, trunk }: { p: CardProps; inset: number; trunk: boolean }) {
  // The card grows open from its row, once, when it is pinned (#55).
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) ref.current?.querySelector(':scope > .card')?.animate([{ opacity: 0, transform: 'translateY(-4px) scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: `cubic-bezier(${EASE.join(',')})` })
  }, [])
  return <div ref={ref} className="pin-slot" style={{ paddingLeft: inset }}>{trunk && <TrunkOn />}<AgentCard {...p} /></div>
}

// The card's left edge in the map: on the helpers' avatar column, 12px out (the card's own padding).
export const MAP_INSET = 8 + STEP - 12

// The live tree as the agent map: each orchestrator, then every helper under it on its own row (board #43).
export function liveRowItems({ m, v, isAll, now, mainUsd, earlierFor }: {
  m: Model; v: Visible; isAll: boolean; now: number; mainUsd: number; earlierFor: (sessionId: string) => React.ReactNode
}): JSX.Element[] {
  const t0 = Math.min(now - 1000, ...m.tree.map(r => r.startedAt ?? now))
  // All sessions: an orchestrator's "(N)" counts its agents still working (its finished ones are inside it).
  const busy = (x: Run): number => v.kidsOf(x.id).reduce((a, k) => a + Number(k.now !== 'done') + busy(k), 0)
  // First the order (each row with its depth and the block it belongs to), so a row knows whether its block goes on below it.
  const seq: { r: Run; depth: number; blk: string; kids: number }[] = []
  const walk = (r: Run, depth: number, blk: string) => {
    const kidsShown = v.kidsOf(r.id)
    // Every level starts unfolded in the map; Left/Right arrows still fold and unfold a parent.
    const open = kidsShown.length > 0 && (deck.openState[deck.openKey(r.id)] ?? true)
    seq.push({ r, depth, blk, kids: open ? kidsShown.length : 0 })
    if (open) for (const k of kidsShown) walk(k, depth + 1, blk)
  }
  for (const r of m.roots) if (!v.gone.has(r.id)) walk(r, 0, r.id)
  // The lit block: the pinned row's, else the hovered row's. Its line stays strong while the rest steps back.
  const hv = hover.get()
  const selBlk = seq.find(x => deck.detailOpen(x.r.id))?.blk
  const litBlk = selBlk ?? hv.blk
  // An orchestrator lit (hovered, or pinned) lights its whole tree: every helper row in its block (board #56).
  const litId = seq.find(x => deck.detailOpen(x.r.id))?.r.id ?? hv.id
  const wholeTree = !!litBlk && litId === litBlk
  const items: JSX.Element[] = []
  seq.forEach(({ r, depth, blk, kids }, i) => {
    const working = r.now !== 'done'
    const segs = (r.segments ?? []).filter(s => s.end > s.start)
    const end = working ? now : Math.max(r.startedAt ?? t0, Number(r.endedAt) || 0, ...segs.map(s => s.end))
    const sel = deck.detailOpen(r.id)
    const cnt = isAll && isMainRow(r) ? busy(r) : v.below.get(r.id)!
    const sub = depth > 0
    const blockGoesOn = seq[i + 1]?.blk === blk
    const cls = 'row map' + (working ? ' working' : ' done') + (isQueued(r) ? ' queued' : '') + (sub ? ' sub' : ' orch') +
      (kids ? ' parent open' : '') + (sel ? ' sel' : '') + (sel || (!selBlk && hv.id === r.id) || (wholeTree && blk === litBlk) ? ' hov' : '') + (blk === litBlk ? ' blk-on' : '')
    const p: CardProps = { r, end, after: isAll && isMainRow(r) ? earlierFor(String(r.sessionOf)) : undefined }
    cards.set(r.id, { ...p, list: 'agents' })
    const color = roleOf(r)?.c ?? 'var(--fg3)'
    items.push(<Fold key={r.id} slide><RowShell id={r.id} className={cls} sel={sel} blk={blk} inset={MAP_INSET} mark={sub ? color : undefined}
      gut={<Gut depth={depth} down={kids > 0} last={!blockGoesOn} working={working} color={color} />}
      lead={<div className="lead">{Array.from({ length: depth }, (_, k) => <span key={k} className="g" />)}<Logo r={r} role iconOf={r.type === 'project' ? m.kids.get(r.id)?.find(k => k.sessionOf)?.sessionOf : undefined} /></div>}
      mid={<>
        {r.type === 'project' ? null : <ModelName model={r.model} col />}<TitleNote r={r} note="" />{cnt ? <Count n={r.type === 'project' ? kids : cnt} /> : null}<StepRing r={r} /><Marks r={r} />
        {!isMainRow(r) && r.type !== 'project' && !working ? <RowAction r={r} /> : null}
      </>}
      tokens={r.type === 'delegated' && !r.tokens ? '—' : tok(r.tokens ?? 0)}
      cost={r.id === 'main' ? usd(mainUsd) : costOf(r)} /></Fold>)
    if (sel) items.push(<Fold key={detailKey(r.id)}><Pinned p={p} inset={MAP_INSET} trunk={blockGoesOn} /></Fold>)
  })
  return items
}

// The background helper: openable like any agent (its card lists the jobs it has done).
export function triageRowItems(r: Run, now: number): JSX.Element[] {
  const sel = deck.detailOpen(r.id)
  const named: Run = { ...r, label: 'Background helper', short: 'Background helper' }
  const p: CardProps = { r: named, end: r.doing ? now : lastActivity(r) }
  cards.set(r.id, { ...p, list: 'agents' })
  const items = [<Fold key={r.id} slide><RowShell id={r.id} className={'row triage' + (r.doing ? ' working' : ' done') + (sel ? ' sel' : '')} sel={sel}
    lead={plainLead(r)}
    mid={<><ModelName model={r.model} col /><TitleNote r={named} note="" />
      {r.doing ? <span className="rx spin"><Ring className="pr" frac={SPIN_FRAC} hideEmpty /></span> : null}</>}
    tokens={tok(r.tokens ?? 0)} cost={costOf(r)} /></Fold>]
  if (sel) items.push(<Fold key={detailKey(r.id)}><Pinned p={p} inset={0} trunk={false} /></Fold>)
  return items
}

// Earlier agents: finished rows (grey text), each with its card.
export function earlierRowItems(list: Run[], listName = 'hist'): JSX.Element[] {
  const out: JSX.Element[] = []
  for (const h0 of list) {
    const h: Run = { ...h0, now: 'done', past: !h0.live }
    const sel = deck.detailOpen(h.id)
    const p: CardProps = { r: h, end: h.endedAt ?? h.startedAt! }
    cards.set(h.id, { ...p, list: listName })
    out.push(<Fold key={h.id} slide><RowShell id={h.id} className={'row done past' + (sel ? ' sel' : '')} sel={sel}
      lead={plainLead(h)}
      mid={<><ModelName model={h.model} col /><Name r={h} /><Prog r={h} /><Marks r={h} /><span className="kids">{clock(h.startedAt!)}</span></>}
      tokens={h.tokens ? tok(h.tokens) : '—'} cost={costOf(h)} /></Fold>)
    if (sel) out.push(<Fold key={detailKey(h.id)}><Pinned p={p} inset={0} trunk={false} /></Fold>)
  }
  return out
}

// All sessions: chats used in the timeframe that aren't working now. One opens like an agent: its card (from its
// session file, while one exists) with its earlier agents.
export function chatRowItems(chats: Chat[], earlierCount: (sessionId: string) => number, earlierFor: (sessionId: string) => React.ReactNode): JSX.Element[] {
  const items: JSX.Element[] = []
  for (const c of chats) {
    const r = chatRun(c), sel = deck.detailOpen(r.id), n = earlierCount(c.id)
    if (sel || hover.get().id === r.id) deck.ensureChildSnap(c.id)
    const child = deck.childSnaps.get(c.id)
    const listed = deck.sessions.some(s => s.id === c.id)
    const full: Run = { ...(child?.runs?.find(x => x.id === 'main') ?? {}), ...r, now: 'done', tokens: c.tokens, usd: c.usd, session: listed ? c.id : undefined, lastAskAt: child?.lastAsk?.at }
    const segs = (full.segments ?? []).filter(s => s.end > s.start)
    const p: CardProps = { r: full, end: Math.max(full.startedAt ?? c.last, c.last, ...segs.map(s => s.end)), after: earlierFor(c.id) }
    cards.set(r.id, { ...p, list: 'chats' })
    items.push(<Fold key={'chat:' + c.id} slide><RowShell id={r.id} className={'row done past' + (sel ? ' sel' : '')} sel={sel}
      lead={plainLead(r)}
      mid={<><ModelName model={c.model} col /><Name r={r} />{n ? <Count n={n} /> : null}</>}
      tokens={c.tokens ? tok(c.tokens) : '—'} cost={usd(c.usd)} /></Fold>)
    if (sel) items.push(<Fold key={detailKey('chat:' + c.id)}><Pinned p={p} inset={0} trunk={false} /></Fold>)
  }
  return items
}
export const chatRun = (c: Chat): Run => ({ id: `${c.id}:main`, sessionOf: c.id, label: c.title, model: c.model })
