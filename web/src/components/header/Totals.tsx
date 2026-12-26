// Header facts: Tokens and Cost for the chosen window. The cost carries its timeframe in grey (All sessions); hover
// shows the last 10 minutes; click (All sessions) opens the timeframe menu (Active, 24h, 7d, 30d), the page's menu part.
import { useRef } from 'react'
import { deck as d_, useDeckOn } from '../../data/store'
import { Icon } from '../../icons/Icon'
import { MINUTE, tok, usd } from '../../lib/format'
import { WINS, type Win } from '../../lib/types'
import { Pop } from '../motion'
import { Roll } from '../Roll'

export const WIN_LABEL: Record<Win, string> = { active: 'Active', '24h': '24h', '7d': '7d', '30d': '30d' }
// Pace shows from this much spent in the last 10 minutes; the cache warning in its last 10 minutes.
const MIN_PACE_USD = 0.01
const CACHE_WARN_MS = 10 * MINUTE

export function Totals() {
  const deck = useDeckOn(() => [d_.snap, d_.math, d_.sessionsFor(d_.snap), d_.childV])
  const btn = useRef<HTMLButtonElement>(null)
  const snap = deck.snap
  if (!snap || !deck.prefs.stats) return null
  const day = snap.sessionId === 'all' ? snap.day : undefined
  const m = day ? null : deck.model(snap)
  const total = day ? day.usd : snap.totalUsd ?? 0
  const tokens = day ? day.tokens : m!.runs.reduce((a, r) => a + (r.tokens ?? 0), m!.removed.tokens)
  const mm = deck.math?.id === snap.sessionId ? deck.math : null
  const left = (mm?.cache?.until ?? 0) - Date.now()
  const [tip, sub] = [
    (mm?.pace?.last10 ?? 0) >= MIN_PACE_USD ? `+${usd(mm!.pace!.last10)} last 10 min` : '',
    left > 0 && left <= CACHE_WARN_MS ? `saved copy expires in ${Math.ceil(left / MINUTE)}m` : '',
  ].filter(Boolean)
  const win = (day?.win ?? deck.win) as Win
  const open = !!day && deck.costOpen
  const pick = (w: Win) => { deck.setWin(w); deck.setCost(false); btn.current?.focus() }
  return <>
    <div className="hd-f"><dt>Tokens</dt><dd className="num"><Roll v={tok(tokens)} /></dd></div>
    <div className="hd-f"><dt>Cost</dt><dd className="costw">
      <button ref={btn} className="costb" id="costb" aria-haspopup={day ? 'menu' : undefined} aria-expanded={day ? open : undefined}
        data-tip={open ? undefined : tip} data-sub={open ? undefined : sub}
        onClick={() => { if (day) { deck.setMenu(false); deck.setSettings(false); deck.setCost(!open) } }}>
        <b><i>≈</i> <Roll v={usd(total)} /></b>{day && <i>{WIN_LABEL[win]}</i>}
      </button>
      <WinMenu open={open} win={win} onPick={pick} />
    </dd></div>
  </>
}

// The timeframe menu (#46): Active, 24h, 7d, 30d, the chosen one ticked. The header's cost and the usage graph (#82)
// both open it and both set deck.win, so they always agree. Arrow keys move between the items.
export function WinMenu({ open, win, onPick }: { open: boolean; win: Win; onPick: (w: Win) => void }) {
  const onKey = (e: React.KeyboardEvent) => {
    const items = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    const i = items.indexOf(document.activeElement as HTMLElement)
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    items[(i + step + items.length) % items.length]?.focus()
  }
  return <Pop open={open} className="menu cmenu" role="menu">
    <div onKeyDown={onKey}>{WINS.map(w => <button key={w} role="menuitemradio" aria-checked={w === win} onClick={() => onPick(w)}>
      <span className="name">{WIN_LABEL[w]}</span><span className="tick">{w === win ? <Icon name="check" /> : null}</span>
    </button>)}</div>
  </Pop>
}
