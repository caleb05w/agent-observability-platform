// An opened orchestrator: its project's routing table (each lane's area, what it owns, current helper, status).
// Only the routes for now (board #16; the server still parses the rules board). Nothing when there is no table.
import { useDeck } from '../../data/store'
import { localId } from '../../lib/ids'
import { shortOf } from '../../lib/agents'
import { Logo } from '../common'
import type { Run } from '../../lib/types'

// The live agent row a lane's "Current helper" names: by agent id, else by its name or short title.
function helperRun(runs: Run[], helper: string): Run | undefined {
  const h = helper.trim().toLowerCase()
  if (!h) return undefined
  // An Orca (Sol) worker's row id is "orca:ctx_…"; the routes file names it by the bare id, often with a note
  // ("ctx_ec85035bf66d (Sol)", "Sol ctx_…"). So ids are compared without their "source:" prefix, as whole words.
  const bare = (r: Run) => localId(r).toLowerCase().replace(/^[a-z]+:/, '')
  const words = h.split(/[^a-z0-9_-]+/)
  return runs.find(r => localId(r).toLowerCase() === h || bare(r) === h || bare(r).length >= 8 && words.includes(bare(r)))
    ?? runs.find(r => [r.label, r.short, shortOf(r)].some(x => x && x.trim().toLowerCase() === h))
}

// Select the helper's row and bring it into view: its parent unfolded first, and a finished helper's
// "Earlier agents" list opened when that is where its row is.
function goTo(r: Run, sessionId: string, deck: ReturnType<typeof useDeck>) {
  if (r.parentId) deck.toggleFold(r.parentId, true)
  const find = () => document.querySelector<HTMLElement>(`[data-run="${CSS.escape(r.id)}"]`)
  const show = (el: HTMLElement) => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true }) }
  requestAnimationFrame(() => {
    const el = find()
    if (el) return show(el)
    if (deck.snap?.sessionId === 'all') deck.toggleFold('earlier:' + sessionId, true)
    else if (!deck.histOpen) deck.toggleHist()
    let tries = 0
    const retry = () => { const e = find(); if (e) show(e); else if (++tries < 20) setTimeout(retry, 50) }
    setTimeout(retry, 50)
  })
}

const NO_OWNER = 'No agent owns this yet'

export function Orchestration({ sessionId }: { sessionId: string }) {
  const deck = useDeck()
  const o = deck.orchestrationOf(sessionId)
  if (!o) return null
  const routes = o.routes ?? []
  // Live rows first, then finished ones from the session's history (a lane's owner may have finished).
  const runs = [...(deck.snap?.runs ?? []), ...deck.agentRows].filter(r => (r.sessionOf ?? deck.snap?.sessionId) === sessionId && r.type !== 'triage')
  // Every lane, owned ones first so you see who is on what; unowned lanes after (board #22). Stable within each group.
  const withOwner = routes.map(x => ({ x, r: helperRun(runs, x.helper) }))
  const rows = [...withOwner.filter(w => w.r), ...withOwner.filter(w => !w.r)]
  if (!routes.length) return null
  // One line per lane on a three-part grid: icon slot, the lane (what it owns in grey underneath), then its helper
  // (a link to that row) with the status underneath, right-aligned. A lane with no helper shows only its status.
  return <div className="orch">
    <div className="orch-h">Routes</div>
    <ul className="orch-routes">{rows.map(({ x, r }, i) => {
      // The owner's avatar (with its role badge) when a live helper owns the lane, else an empty dashed slot (board #21).
      const named = x.helper && x.helper.trim() !== '—' ? x.helper.trim() : ''
      return <li key={i}>
        <span className="orch-ic">{r ? <Logo r={r} role /> : <span className="logo no-owner" role="img" aria-label={NO_OWNER} data-tip={NO_OWNER} />}</span>
        <span className="orch-area"><span>{x.area}</span>{x.owns && <small>{x.owns}</small>}</span>
        <span className="orch-side">
          {r ? <button className="orch-helper" onClick={() => goTo(r, sessionId, deck)}>{shortOf(r)}</button> : named ? <span className="orch-helper">{named}</span> : null}
          {x.status && <em className="orch-status">{x.status}</em>}
        </span>
      </li>
    })}</ul>
  </div>
}
