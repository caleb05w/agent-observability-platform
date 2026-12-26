// Agents: the agent map of live rows, the background helper row, Earlier agents, and (All sessions) Previous orchestrators.
// Hovering a row lights its line and floats its card after a short wait; a click or Enter pins the card in place; Escape closes.
import { memo, useEffect, useLayoutEffect } from 'react'
import { AnimatePresence, m as M, useReducedMotion } from 'motion/react'
import { deck as d_, useDeckOn } from '../../data/store'
import { Icon } from '../../icons/Icon'
import { Appear, Rows, POP_IN, POP_OUT } from '../motion'
import { isMainRow, lastActivity } from '../../lib/agents'
import { plural } from '../../lib/format'
import { askDone, askGrades, askTitles } from '../../lib/modAsks'
import { earlierAgents, visibleTree, type Model } from '../../lib/tree'
import type { Run } from '../../lib/types'
import { cards, chatRowItems, chatRun, earlierRowItems, liveRowItems, MAP_INSET, triageRowItems } from './rowItems'
import { AgentCard } from '../card/AgentCard'
import { hover, paintLit, useHover } from './hover'
import { onRowClick, onRowKey } from './rowEvents'
import { useReveal } from './useReveal'
import { ShowMore } from '../common'
import { Section, SecHead, SecPanel } from '../Section'
import { MEM_TOP } from '../ProjectMemory'

// A folded "Earlier agents" list with its own toggle.
function EarlierToggle({ open, n, onToggle }: { open: boolean; n: number; onToggle: (e: React.MouseEvent) => void }) {
  return <button className="hist-h" aria-expanded={open} onClick={onToggle}>
    <span className="cv"><Icon name="chev" /></span>Earlier agents <em>{n}</em></button>
}

export const Agents = memo(function Agents({ m, mainUsd, showAgents, showChats }: { m: Model; mainUsd: number; showAgents: boolean; showChats: boolean }) {
  const deck = useDeckOn(() => [d_.agentHist, d_.chats, d_.sessionIds, d_.titles, d_.grades, d_.done, d_.childV])
  const snap = m.snap
  const sid = snap.sessionId
  const isAll = sid === 'all'
  const now = snap.updatedAt ?? Date.now()
  const v = visibleTree(m, isAll)
  const past = earlierAgents(m, v, deck.agentRows, isAll, deck.win)

  // All sessions: each orchestrator's finished agents, kept inside it (a folded "Earlier agents" at the end of its breakdown).
  const pastBy = new Map<string, Run[]>()
  if (isAll) for (const h of past) { const k = String(h.sessionOf ?? ''); (pastBy.get(k) ?? pastBy.set(k, []).get(k)!).push(h) }
  const earlierFor = (sessionId: string) => {
    const list = pastBy.get(sessionId) ?? []
    if (!list.length) return null
    const key = 'earlier:' + sessionId, open = deck.isOpen(key)
    return <div>
      <EarlierToggle open={open} n={list.length} onToggle={e => { e.stopPropagation(); deck.toggleFold(key) }} />
      <Appear>{open && <div className="rows hist"><Rows key={key}>{earlierRowItems(list, 'agents')}</Rows></div>}</Appear>
    </div>
  }

  // One session: its background helper and its Earlier agents go inside its box, below its helpers (#68).
  const inBox = <Appear>{!isAll && past.length > 0 && <div>
    <EarlierToggle open={deck.histOpen} n={past.length} onToggle={() => deck.toggleHist()} />
    <Appear>{deck.histOpen && <div className="rows hist"><Rows key={sid}>{earlierRowItems(past, 'agents', MAP_INSET)}</Rows></div>}</Appear>
  </div>}</Appear>
  const boxed = !!m.roots.length
  const items = liveRowItems({ m, v, isAll, now, mainUsd, earlierFor, triage: boxed ? m.triage : undefined, earlier: boxed && !isAll && past.length > 0 ? inBox : undefined, earlierOpen: deck.histOpen })
  if (m.triage && !boxed) items.push(...triageRowItems(m.triage, now))

  // All sessions: the chats working now go with "Active" to the server; every other chat used in the timeframe
  // is a Previous orchestrator (newest first, its amounts for the timeframe). Clicking opens it while its session is listed.
  if (isAll) deck.activeIds = [...v.active]
  const idle = isAll && deck.win !== 'active' && deck.chats?.win === deck.win ? deck.chats.rows.filter(c => !v.active.has(c.id)) : []
  const prevShown = isAll && showChats && idle.length > 0
  // The first few, the rest behind "+N more" (like Project memory; remembered for this tab).
  const prevMore = !!deck.memMore.chats
  const chatItems = prevShown ? chatRowItems(prevMore ? idle : idle.slice(0, MEM_TOP), id => pastBy.get(id)?.length ?? 0, earlierFor) : []

  useReveal(m, v, past, showAgents)

  // Escape closes the pinned card and puts focus back on its row. A row that is pinned has no floating card.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || deck.menuOpen || deck.settingsOpen || deck.costOpen) return
      hover.clear()
      const id = deck.closeDetail()
      if (id) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-run="${CSS.escape(id)}"]`)?.focus())
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [deck])

  // Ask the mod for short titles, done lists and grades it doesn't have yet (after paint, never during it).
  useEffect(() => {
    askTitles([...m.tree, ...past, ...idle.map(chatRun)])
    askDone(past.map(h => ({ ...h, now: 'done' })))
    askGrades([
      ...m.tree.filter(r => !isMainRow(r) && r.now === 'done').map(r => ({ id: r.id, label: r.label, brief: r.brief, result: r.result, usd: r.usd ?? 0, ms: lastActivity(r) - (r.startedAt ?? lastActivity(r)), errors: r.errors ?? 0, endedAt: lastActivity(r) })),
      ...past.map(h => ({ id: h.id, label: h.label, brief: h.brief, result: h.result, usd: h.usd ?? 0, ms: (h.endedAt ?? h.startedAt!) - h.startedAt!, errors: h.errors ?? 0, endedAt: h.endedAt, startedAt: h.startedAt })),
    ])
  })

  const tops = m.roots.length, subs = m.tree.length - tops
  // A list's hover handling and its floating card. While a card is pinned, hovering does nothing (the pinned card stays the focus).
  // The map lights the hovered or pinned row's line on the DOM (paintLit): after each render, and on hover changes,
  // which re-render nothing here.
  useLayoutEffect(() => paintLit(document.getElementById('agents')))
  useEffect(() => hover.subscribe(() => paintLit(document.getElementById('agents'))), [])
  const pinned = Object.values(deck.detailState).some(Boolean)
  useEffect(() => { if (pinned) hover.clear() }, [pinned])
  const listProps = (list: string) => ({
    onClick: onRowClick, onKeyDown: onRowKey,
    className: 'rows',
    onMouseOver: (e: React.MouseEvent) => {
      const t = e.target as Element
      if (pinned || t.closest('.card')) return
      const row = t.closest<HTMLElement>('[data-run]')
      if (!row || !e.currentTarget.contains(row)) return
      hover.enter(list, row)
      // A Previous orchestrator's card comes from its session file: load it on hover.
      if (list === 'chats' && row.dataset.run?.endsWith(':main')) deck.ensureChildSnap(row.dataset.run.slice(0, -':main'.length))
    },
    onMouseLeave: () => hover.clear(),
  })
  const floating = (list: string) => <HoverCard list={list} />
  // Rows are keyed by agent id inside <Rows>: a new agent unfolds once, a leaving one folds away, the rest stay still.
  // Earlier agents sit at the end of the Agents section (All sessions keeps them inside each orchestrator instead).
  const earlier = <Appear>{past.length > 0 && <div>
    <EarlierToggle open={deck.histOpen} n={past.length} onToggle={() => deck.toggleHist()} />
    <Appear>{deck.histOpen && <div id="hist" {...listProps('hist')}><Rows key={sid}>{earlierRowItems(past)}</Rows>{floating('hist')}</div>}</Appear>
  </div>}</Appear>
  return <>
    <Appear>{(showAgents || (!isAll && past.length > 0)) && (
      <section className="sec">
        <Appear>{showAgents && <div><SecHead k="agents" title={isAll ? 'Session orchestrators' : 'Agents'} count={isAll ? `${v.active.size}` : `${m.tree.length} · ${tops} main, ${plural(subs, 'subagent', 'subagents')}`} />
        <SecPanel k="agents"><div className="empty" hidden={items.length > 0}>{isAll ? 'No agents working' : 'No agents yet'}</div>
        <div id="agents" {...listProps('agents')}><Rows key={sid}>{items}</Rows>{floating('agents')}</div></SecPanel></div>}</Appear>
        {!isAll && !boxed && earlier}
      </section>
    )}</Appear>
    <Appear>{prevShown && (
      <Section k="chats" id="sec-chats" title="Previous orchestrators" count={idle.length}>
        <div id="chats" {...listProps('chats')}><Rows key={sid}>{chatItems}</Rows>{floating('chats')}</div>
        <ShowMore open={prevMore} hiddenCount={idle.length - MEM_TOP} hidden={idle.length <= MEM_TOP} onToggle={() => deck.toggleMemMore('chats')} />
      </Section>
    )}</Appear>
  </>
})

// The card floating under the hovered row of this list (board #52): it grows out of the row and goes quickly.
function HoverCard({ list }: { list: string }) {
  const h = useHover()
  const deck = useDeckOn(() => [])
  const reduce = useReducedMotion()
  const c = h.card && h.card.list === list && !deck.detailOpen(h.card.id) ? h.card : null
  const p = c ? cards.get(c.id) : undefined
  const hid = reduce ? { opacity: 0 } : { opacity: 0, transform: 'translateY(-4px) scale(0.98)' }
  return <AnimatePresence>
    {c && p && <M.div key={c.id} className="card-float" style={{ top: c.top, left: c.inset }}
      initial={hid} animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }} exit={{ opacity: 0, transition: POP_OUT }}
      transition={POP_IN}>
      <AgentCard r={p.r} end={p.end} after={p.after} />
    </M.div>}
  </AnimatePresence>
}
