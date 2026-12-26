// The agent map's marks for one row (board #40, #41, #43, #49, #50). Each orchestrator has one straight line down the
// left. Each helper branches off it on its own row: a dot on the line, then a short stroke to its avatar. Working:
// dashed, in the helper's role colour, drifting (an HTML strip moved by transform, so the drift never repaints; see
// WorkingLane). Finished: solid soft green, with a green check on the line instead of the dot (#63).
// Sizes come from lib/size.ts, shared with the CSS (#64).
// Every mark sits on a ring of the row's background (--cut) that cuts the line around it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DUR, EASE_CSS, reduced } from '../motion'
import { deck } from '../../data/store'
import { SVGS } from '../../icons/svgs'
import { AV, MID, ROW, STEP, TILE, TRUNK } from '../../lib/size'

const CHECK = SVGS.check.inner.replace('stroke-width="1.5"', 'stroke-width="2.6"')

// Marks that appear while you watch play their entrance once (the stroke draws in, the check pops in); ones already
// there when the page first painted stay still. One-shot animations (WAAPI) on mount, so a row moving in the list
// never replays them. Off under reduced motion.
function useEnter<T extends Element>(frames: Keyframe[], ms: number) {
  const ref = useRef<T>(null)
  const [play] = useState(() => Date.now() > deck.introUntil)
  useLayoutEffect(() => {
    if (play && !reduced()) ref.current?.animate(frames, { duration: ms, easing: EASE_CSS })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return ref
}

// Working strokes drift only while they are on screen (the browser already stops them in a hidden tab).
const onScreen = typeof IntersectionObserver === 'undefined' ? null
  : new IntersectionObserver(es => { for (const e of es) e.target.classList.toggle('off', !e.isIntersecting) })

// A working helper's stroke (#40): the same 4px dash, 3px gap, 1.5px line the SVG drew, as a strip of HTML. Its dashes
// are a background on a child one dash longer than the strip; the drift slides that child by one dash, a transform
// the compositor runs by itself. An SVG dash offset repainted the row 60 times a second, on screen or off.
function WorkingLane({ end, draw }: { end: number; draw: React.RefObject<HTMLSpanElement> }) {
  useEffect(() => {
    const el = draw.current
    if (!el || !onScreen) return
    onScreen.observe(el)
    return () => onScreen.unobserve(el)
  }, [draw])
  return <span ref={draw} className="lane-w" style={{ left: TRUNK, top: MID - 0.75, width: end - TRUNK }}><i /></span>
}

function Merge() {
  const ref = useEnter<SVGGElement>([{ transform: 'scale(0.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], DUR.state)
  return <g ref={ref} className="merge">
    <circle cx={TRUNK} cy={MID} r={5.5} />
    <svg x={TRUNK - 5} y={MID - 5} width={10} height={10} viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: CHECK }} />
  </g>
}

export function Gut({ depth, down, last, working, color, dead }: {
  depth: number // 0: an orchestrator (or folder); 1+: a helper
  down: boolean // a session row with helpers below: its line drops out of its icon
  dead?: boolean // an earlier agent in its session's box: the same line and mark, solid grey (#68)
  last: boolean // a helper with no row of its block below it: the line stops at its mark
  working: boolean
  color: string
}) {
  const draw = useEnter<Element>([{ transform: 'scaleX(0)' }, { transform: 'none' }], DUR.fold)
  // The session row (a box header): the line drops straight down out of the bottom of its icon tile (#68).
  if (depth === 0) return down ? <svg className="gut" width={60} height={ROW} aria-hidden="true"><path className="trunk" d={`M${TRUNK} ${MID + TILE / 2} V${ROW}`} /></svg> : null
  const end = AV + depth * STEP + 2
  return <span className={'gut' + (dead ? ' dead' : '')} aria-hidden="true" style={{ width: end + 4, height: ROW, '--c': color } as React.CSSProperties}>
    {working && <WorkingLane end={end} draw={draw as React.RefObject<HTMLSpanElement>} />}
    <svg width={end + 4} height={ROW}>
      <path className="trunk" d={`M${TRUNK} 0 V${last ? MID : ROW}`} />
      {!working && <g ref={draw as React.RefObject<SVGGElement>} className="draw"><path className="lane fin" d={`M${TRUNK} ${MID} H${end}`} /></g>}
      <circle className="cut" cx={TRUNK} cy={MID} r={working ? 5.75 : 7.5} />
      {working ? <circle className="node" cx={TRUNK} cy={MID} r={3} /> : <Merge />}
    </svg>
  </span>
}

// Under a pinned card: the block's line carries on past the card to the rows below it.
export const TrunkOn = () => <span className="trunk-on" aria-hidden="true" />
