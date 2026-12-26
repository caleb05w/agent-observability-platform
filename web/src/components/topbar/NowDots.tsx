// Top bar: one dot per helper working now, each in its role colour (grey without a role), then "N working".
import { useDeck } from '../../data/store'
import { isMainRow, isWorking, roleOf } from '../../lib/agents'
import { buildModel } from '../../lib/tree'
import { Roll } from '../Roll'

// More dots than this would crowd the bar; the count still says them all.
const MAX_DOTS = 8

export function NowDots() {
  const deck = useDeck()
  const snap = deck.snap
  if (!snap) return null
  const working = buildModel(snap).tree.filter(r => !isMainRow(r) && r.type !== 'project' && isWorking(r))
  if (!working.length) return null
  return <span className="now">
    <span className="now-dots" aria-hidden="true">{working.slice(0, MAX_DOTS).map(r =>
      <i key={r.id} style={{ '--c': roleOf(r)?.c ?? 'var(--fg3)' } as React.CSSProperties} />)}</span>
    <span className="now-n"><b><Roll v={String(working.length)} /></b> working</span>
  </span>
}
