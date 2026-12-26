// Builders for the keyed row lists. They return flat arrays of <Fold>s (a row, then its pinned card when it has one),
// not components, because <Rows> animates only its direct children. Each builder also files every row's card props
// under its id (cards), so the floating hover card can show the same card.
import { deck } from '../../data/store'
import { Logo, ModelName, Name, Marks } from '../common'
import { AgentCard, type CardProps } from '../card/AgentCard'
import { useLayoutEffect, useRef } from 'react'
import { Fold, Rows } from '../motion'
import { ProjectIcon } from '../ProjectIcon'
import { Count, Prog, RowAction, RowShell, SPIN_FRAC, StepRing, TitleNote } from './RowParts'
import { Gut, TrunkOn } from './Gut'
import { AV, STEP } from '../../lib/size'
import { Ring } from '../Ring'
import { usd, tok, clock } from '../../lib/format'
import { isMainRow, isQueued, lastActivity, roleOf, workingOn } from '../../lib/agents'
import type { Model, Visible } from '../../lib/tree'
import type { Chat, Run } from '../../lib/types'

const detailKey = (key: string) => key + '\u0000detail'
const plainLead = (r: Run) => <div className="lead"><Logo r={r} role /></div>
const costOf = (r: Run) => r.costKnown === false ? '—' : usd(r.usd ?? 0)

// A row's element, reused while everything it is drawn from is the same (by reference: polled runs keep their
// identity while unchanged, lib/share.ts). React skips an element it already has, so a poll that changed one agent
// re-renders that agent's row only. Your actions (deck.ui) redraw every row.
const rowCache = new Map<string, { deps: unknown[]; el: JSX.Element }>()
const ROW_CACHE_MAX = 600
function keep(key: string, deps: unknown[], make: () => JSX.Element): JSX.Element {
  const hit = rowCache.get(key)
  if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => Object.is(d, deps[i]))) return hit.el
  if (rowCache.size > ROW_CACHE_MAX) rowCache.clear()
  const el = make()
  rowCache.set(key, { deps, el })
  return el
}

// Every row's card, by row id, with the list it sits in (a hover card shows inside that list).
export const cards = new Map<string, CardProps & { list: string }>()

// A row's details, pinned under it in place: a nested section on the list's own surface, not a floating card (board
// #71). It unfolds from its row and pushes the rows below down (#53, #55: the <Fold> around it). Its content starts on the row's name column (measured, so it follows the
// row at every width and depth) and ends on the row's cost column. In the map the block's line carries on past it.
function Pinned({ p, inset, trunk }: { p: CardProps; inset: number; trunk: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const slot = ref.current
    const row = slot?.parentElement?.previousElementSibling?.querySelector<HTMLElement>(':scope > .row')
    if (!slot || !row) return
    const place = () => {
      const mid = row.querySelector('.mid'), first = mid?.firstElementChild
      const name = first?.matches('.mdl.col') ? first.nextElementSibling : first
      const cost = row.querySelector('.c-usd')
      if (!name || !cost) return
      const box = slot.getBoundingClientRect()
      slot.style.paddingLeft = Math.round(name.getBoundingClientRect().left - box.left) + 'px'
      slot.style.paddingRight = Math.round(box.right - cost.getBoundingClientRect().right) + 'px'
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(row)
    return () => ro.disconnect()
  }, [])
  return <div ref={ref} className="pin-slot" style={{ paddingLeft: inset }}>{trunk && <TrunkOn />}<AgentCard {...p} nested /></div>
}

// The card's left edge in the map: on the helpers' avatar column, 12px out (the card's own padding).
export const MAP_INSET = AV + STEP - 12

// A session's mark in its box header: its project icon on a small dark tile (board #68); with no icon, its avatar.
const SessionTile = ({ id, fallback }: { id?: string; fallback: React.ReactNode }) =>
  <ProjectIcon id={id} fallback={fallback} wrap="logo stile" />

// The live tree as the agent map: each orchestrator, then every helper under it on its own row (board #43). Each
// session (each block) is its own bordered box, its orchestrator row the box header (board #68).
// One session's own extra rows go in its box, below its helpers (#68): the background helper on the trunk like any
// helper, then the "Earlier agents" fold.
export function liveRowItems({ m, v, isAll, now, mainUsd, earlierFor, triage, earlier, earlierOpen }: {
  m: Model; v: Visible; isAll: boolean; now: number; mainUsd: number; earlierFor: (sessionId: string) => React.ReactNode
  triage?: Run; earlier?: React.ReactNode; earlierOpen?: boolean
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
  // Which rows light up (.hov, .blk-on: the pinned or hovered row's block, #56) is painted on the DOM by paintLit
  // (hover.ts), so a hover never re-renders the list.
  // The box the extra rows join: the main conversation's, else the first.
  const tailBlk = seq.find(x => x.depth === 0 && isMainRow(x.r))?.blk ?? seq[0]?.blk
  const boxes = new Map<string, JSX.Element[]>()
  seq.forEach(({ r, depth, blk, kids }, i) => {
    const items = boxes.get(blk) ?? boxes.set(blk, []).get(blk)!
    const working = r.now !== 'done'
    const segs = (r.segments ?? []).filter(s => s.end > s.start)
    const end = working ? now : Math.max(r.startedAt ?? t0, Number(r.endedAt) || 0, ...segs.map(s => s.end))
    const sel = deck.detailOpen(r.id)
    const cnt = isAll && isMainRow(r) ? busy(r) : v.below.get(r.id)!
    const sub = depth > 0
    const wk = sub ? '' : workingOn(r) // what an orchestrator is on, after its name (#81)
    // The line runs on past the last helper to the background helper, or (open) down to the earlier agents.
    const lineOn = !!triage || (!!earlier && !!earlierOpen)
    const blockGoesOn = seq[i + 1]?.blk === blk || (lineOn && blk === tailBlk)
    const cls = 'row map' + (working ? ' working' : ' done') + (isQueued(r) ? ' queued' : '') + (sub ? ' sub' : ' orch') +
      (kids ? ' parent open' : '') + (sel ? ' sel' : '')
    const p: CardProps = { r, end, after: isAll && isMainRow(r) ? earlierFor(String(r.sessionOf)) : undefined }
    cards.set(r.id, { ...p, list: 'agents' })
    const color = roleOf(r)?.c ?? (working ? 'var(--working)' : 'var(--fg3)') // no role: orange while working (#62)
    items.push(keep('live:' + r.id, [r, depth, blk, kids, sel, cnt, blockGoesOn, r.id === 'main' ? mainUsd : 0, r.type === 'project' ? m : null, deck.snap?.sessionId, deck.ui, deck.titles],
      () => <Fold key={r.id} slide><RowShell id={r.id} className={cls} sel={sel} blk={blk} inset={MAP_INSET} mark={sub ? color : undefined}
      gut={<Gut depth={depth} down={kids > 0} last={!blockGoesOn} working={working} color={color} />}
      // The session row's tile sits in the gutter on the trunk: the root the block's line drops out of (#68).
      lead={<div className="lead">{Array.from({ length: depth }, (_, k) => <span key={k} className="g" />)}{sub
        ? <Logo r={r} role />
        : <SessionTile id={r.type === 'project' ? m.kids.get(r.id)?.find(k => k.sessionOf)?.sessionOf : r.sessionOf ?? deck.snap?.sessionId} fallback={<Logo r={r} role />} />}</div>}
      mid={<>
        {r.type === 'project' ? null : <ModelName model={r.model} col />}<TitleNote r={r} note="" />{cnt ? <Count n={r.type === 'project' ? kids : cnt} /> : null}{wk ? <span className="orch-now">{wk}</span> : null}<StepRing r={r} /><Marks r={r} />
        {!isMainRow(r) && r.type !== 'project' && !working ? <RowAction r={r} /> : null}
      </>}
      tokens={r.type === 'delegated' && !r.tokens ? '—' : tok(r.tokens ?? 0)}
      cost={r.id === 'main' ? usd(mainUsd) : costOf(r)} /></Fold>))
    if (sel) items.push(<Fold key={detailKey(r.id)}><Pinned p={p} inset={MAP_INSET} trunk={blockGoesOn} /></Fold>)
  })
  if (tailBlk) {
    const tail = boxes.get(tailBlk)!
    if (triage) {
      const r = triage, sel = deck.detailOpen(r.id), working = !!r.doing
      const named: Run = { ...r, label: 'Background helper', short: 'Background helper' }
      const p: CardProps = { r: named, end: working ? now : lastActivity(r) }
      cards.set(r.id, { ...p, list: 'agents' })
      const cls = 'row map sub triage' + (working ? ' working' : ' done') + (sel ? ' sel' : '')
      tail.push(<Fold key={r.id} slide><RowShell id={r.id} className={cls} sel={sel} blk={tailBlk} inset={MAP_INSET} mark={working ? 'var(--working)' : undefined}
        gut={<Gut depth={1} down={false} last={!(earlier && earlierOpen)} working={working} color={working ? 'var(--working)' : 'var(--fg3)'} />}
        lead={<div className="lead"><span className="g" /><Logo r={r} role /></div>}
        mid={<><ModelName model={r.model} col /><TitleNote r={named} note="" />
          {working ? <span className="rx spin"><Ring className="pr" frac={SPIN_FRAC} hideEmpty /></span> : null}</>}
        tokens={tok(r.tokens ?? 0)} cost={costOf(r)} /></Fold>)
      if (sel) tail.push(<Fold key={detailKey(r.id)}><Pinned p={p} inset={MAP_INSET} trunk={false} /></Fold>)
    }
    if (earlier) tail.push(<Fold key="earlier"><div className={'sbox-more' + (earlierOpen ? ' on' : '')}>{earlier}</div></Fold>)
  }
  return [...boxes].map(([blk, items]) => <Fold key={'box:' + blk}><div className="sbox"><Rows>{items}</Rows></div></Fold>)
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
// In a session's box (inset set) each one also gets the map's line and mark, greyed out (#68).
export function earlierRowItems(list: Run[], listName = 'hist', inset = 0): JSX.Element[] {
  const out: JSX.Element[] = []
  list.forEach((h0, i) => {
    const h: Run = { ...h0, now: 'done', past: !h0.live }
    const sel = deck.detailOpen(h.id)
    const p: CardProps = { r: h, end: h.endedAt ?? h.startedAt! }
    cards.set(h.id, { ...p, list: listName })
    out.push(keep(listName + ':' + h.id, [h0, i === list.length - 1, sel, inset, deck.ui, deck.titles],
      () => <Fold key={h.id} slide><RowShell id={h.id} className={'row done past' + (sel ? ' sel' : '')} sel={sel} inset={inset || undefined}
      gut={inset ? <Gut depth={1} down={false} last={i === list.length - 1} working={false} color="var(--fg3)" dead /> : undefined}
      lead={inset ? <div className="lead"><span className="g" /><Logo r={h} role /></div> : plainLead(h)}
      mid={<><ModelName model={h.model} col /><Name r={h} /><Prog r={h} /><Marks r={h} /><span className="kids">{clock(h.startedAt!)}</span></>}
      tokens={h.tokens ? tok(h.tokens) : '—'} cost={costOf(h)} /></Fold>))
    if (sel) out.push(<Fold key={detailKey(h.id)}><Pinned p={p} inset={inset} trunk={false} /></Fold>)
  })
  return out
}

// All sessions: chats used in the timeframe that aren't working now. One opens like an agent: its card (from its
// session file, while one exists) with its earlier agents.
export function chatRowItems(chats: Chat[], earlierCount: (sessionId: string) => number, earlierFor: (sessionId: string) => React.ReactNode): JSX.Element[] {
  const items: JSX.Element[] = []
  for (const c of chats) {
    const r = chatRun(c), sel = deck.detailOpen(r.id), n = earlierCount(c.id)
    if (sel) deck.ensureChildSnap(c.id) // hovered: Agents asks for it (listProps)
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
