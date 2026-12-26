// The usage graph under the header (board #74, #82): the running total of cost over the page's timeframe, in a white
// card panel like the sections. One blue line (--a-researching) rising as spend adds up, a soft blue fill under it
// fading to nothing. Top left: "Cost" and the timeframe menu (the header cost's menu, the same deck.win, so changing
// either changes both, in both views); top right: the totals "<tokens> · <cost>"; grey cost labels on the left. Hovering (or arrow keys while it has focus) shows a thin guide and the time, tokens and cost at that point.
// It watches only deck.hours (replaced only when a figure changes), never the whole store, so polls don't redraw it.
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { deck } from '../../data/store'
import { DAY, tok, usd } from '../../lib/format'
import type { Hours, Win } from '../../lib/types'
import { Icon } from '../../icons/Icon'
import { WIN_LABEL, WinMenu } from './Totals'

const H = 88 // the drawing's height, px: with the label line and padding the panel is about 130px
const LEFT = 32 // room for the y labels
const BOTTOM = 16 // room for the x labels
const TOP = 4

const hoursNow = () => {
  const s = deck.snap
  if (!s || !deck.prefs.stats) return null
  const h = deck.hours
  return h && h.key.split('|')[0] === s.sessionId ? h : null
}
const useHours = () => useSyncExternalStore(deck.subscribe, hoursNow)
const useWin = () => useSyncExternalStore(deck.subscribe, () => deck.win)

// The axis top: the largest figure rounded up to 1, 1.5, 2, 2.5 or 5 times a power of ten.
function niceTop(max: number) {
  if (max <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(max))
  return ([1, 1.5, 2, 2.5, 5, 10].find(k => k * p >= max) ?? 10) * p
}
const money = (v: number) => '$' + (v >= 10 || v === 0 ? Math.round(v) : v.toFixed(v < 1 ? 2 : 1).replace(/\.0+$/, ''))
const hourOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric' }).replace(/\s/g, '').toLowerCase()
const dateOf = (t: number) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })
// An x label: the hour ("1pm") for a day or less, else the date ("Dec 19"). The readout adds the hour to a date.
const tick = (t: number, span: number) => span > DAY ? dateOf(t) : hourOf(t)
const when = (t: number, span: number) => span > DAY ? `${dateOf(t)}, ${hourOf(t)}` : hourOf(t)

// Running totals: point 0 is the window's start (nothing spent yet), point k the total after k hours. The last point
// is now, partway through the current hour.
function runningTotals(d: Hours) {
  const usdAt = [0], tokAt = [0]
  d.usd.forEach((v, i) => { usdAt.push(usdAt[i] + v); tokAt.push(tokAt[i] + (d.tokens[i] ?? 0)) })
  return { usdAt, tokAt }
}

function Chart({ d, usdAt, tokAt }: { d: Hours; usdAt: number[]; tokAt: number[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [at, setAt] = useState<number | null>(null)
  const grad = 'ug' + useId().replace(/[^a-zA-Z0-9]/g, '')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const n = usdAt.length, top = niceTop(usdAt[n - 1])
  const x = (i: number) => LEFT + i * (w - LEFT) / (n - 1)
  const y = (v: number) => TOP + (H - TOP - BOTTOM) * (1 - v / top)
  const pts = usdAt.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
  const line = 'M' + pts.join('L')
  const area = `${line}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z`
  const span = (d.usd.length - 1) * d.hour // 24h: hours on the axis; 7d and 30d: dates
  const timeAt = (i: number) => Math.min(Date.now(), d.start + i * d.hour)
  const xs = [0, Math.floor((n - 1) / 2), n - 1]
  const onMove = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    setAt(Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left - LEFT) / (w - LEFT) * (n - 1)))))
  }
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setAt(e.key === 'Home' ? 0 : n - 1); return }
    if (e.key === 'Escape') { setAt(null); return }
    if (!step) return
    e.preventDefault()
    setAt(Math.max(0, Math.min(n - 1, (at ?? n - 1) + (at == null ? 0 : step))))
  }
  const left = at != null && x(at) > (w + LEFT) / 2 // past the middle: the readout sits left of the guide
  return <div ref={ref} className="ug-chart" tabIndex={0} aria-label="Cost over time" aria-describedby={grad + 'r'}
    onPointerMove={onMove} onPointerLeave={() => setAt(null)} onKeyDown={onKey} onBlur={() => setAt(null)}>
    {w > 0 && <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} aria-hidden="true">
      <defs><linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" className="ug-stop0" /><stop offset="1" className="ug-stop1" />
      </linearGradient></defs>
      {[0, 0.5, 1].map(f => <line key={f} className="ug-grid" x1={LEFT} x2={w} y1={y(top * f)} y2={y(top * f)} />)}
      {[0, top / 2, top].map(v => <text key={v} x={0} y={y(v) + 3}>{money(v)}</text>)}
      {xs.map((i, k) => <text key={k} x={x(i)} y={H - 2} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}>{tick(timeAt(i), span)}</text>)}
      <path className="ug-area" d={area} fill={`url(#${grad})`} />
      <path className="ug-line" d={line} />
      {at != null && <>
        <line className="ug-guide" x1={x(at)} x2={x(at)} y1={TOP} y2={y(0)} />
        <circle className="ug-dot" cx={x(at)} cy={y(usdAt[at])} r={3} />
      </>}
    </svg>}
    <div id={grad + 'r'} className="ug-read" aria-live="polite" hidden={at == null}
      style={at == null ? undefined : left ? { right: w - x(at) + 8 } : { left: x(at) + 8 }}>
      {at != null && <><span>{when(timeAt(at), span)}</span><span className="num">{tok(tokAt[at])}</span><b className="num">{usd(usdAt[at])}</b></>}
    </div>
  </div>
}

// "Cost" and the chosen timeframe; a click opens the timeframe menu. Click outside or Escape closes it.
function WinPick() {
  const win = useWin()
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    document.addEventListener('click', click)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('click', click); document.removeEventListener('keydown', key) }
  }, [open])
  const pick = (w: Win) => { deck.setWin(w); setOpen(false); btn.current?.focus() }
  return <span ref={box} className="ug-win">
    <button ref={btn} className="costb" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>Cost</span><b>{WIN_LABEL[win]}</b><Icon name="dchev" />
    </button>
    <WinMenu open={open} win={win} onPick={pick} />
  </span>
}

export const UsageGraph = memo(function UsageGraph() {
  const d = useHours()
  if (!d) return null
  const { usdAt, tokAt } = runningTotals(d)
  return <section className="ug" aria-label="Cost">
    <div className="ug-t"><WinPick /><b className="num">{tok(tokAt.at(-1)!)} · {usd(usdAt.at(-1)!)}</b></div>
    <Chart d={d} usdAt={usdAt} tokAt={tokAt} />
  </section>
})
