// The agent map's marks for one row (board #40, #41, #43, #49, #50). Each orchestrator has one straight line down the
// left. Each helper branches off it on its own row: a dot on the line, then a short stroke to its avatar. Working:
// dashed, in the helper's role colour, drifting. Finished: solid soft green, with a green check on the line instead of the dot (#63).
// Sizes come from lib/size.ts, shared with the CSS (#64).
// Every mark sits on a ring of the row's background (--cut) that cuts the line around it.
import { useLayoutEffect, useRef, useState } from 'react'
import { EASE } from '../motion'
import { deck } from '../../data/store'
import { SVGS } from '../../icons/svgs'
import { AV, MID, ROW, STEP, TILE, TRUNK } from '../../lib/size'

const CHECK = SVGS.check.inner.replace('stroke-width="1.5"', 'stroke-width="2.6"')

// Marks that appear while you watch play their entrance once (the stroke draws in, the check pops in); ones already
// there when the page first painted stay still. One-shot animations (WAAPI) on mount, so a row moving in the list
// never replays them. Off under reduced motion.
function useEnter<T extends SVGElement>(frames: Keyframe[], ms: number) {
  const ref = useRef<T>(null)
  const [play] = useState(() => Date.now() > deck.introUntil)
  useLayoutEffect(() => {
    if (play && !matchMedia('(prefers-reduced-motion: reduce)').matches) ref.current?.animate(frames, { duration: ms, easing: `cubic-bezier(${EASE.join(',')})` })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return ref
}

function Merge() {
  const ref = useEnter<SVGGElement>([{ transform: 'scale(0.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], 240)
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
  const draw = useEnter<SVGGElement>([{ transform: 'scaleX(0)' }, { transform: 'none' }], 300)
  // The session row (a box header): the line drops straight down out of the bottom of its icon tile (#68).
  if (depth === 0) return down ? <svg className="gut" width={60} height={ROW} aria-hidden="true"><path className="trunk" d={`M${TRUNK} ${MID + TILE / 2} V${ROW}`} /></svg> : null
  const end = AV + depth * STEP + 2
  return <svg className={'gut' + (dead ? ' dead' : '')} width={end + 4} height={ROW} aria-hidden="true" style={{ '--c': color } as React.CSSProperties}>
    <path className="trunk" d={`M${TRUNK} 0 V${last ? MID : ROW}`} />
    <g ref={draw} className="draw"><path className={'lane' + (working ? ' working' : ' fin')} d={`M${TRUNK} ${MID} H${end}`} /></g>
    <circle className="cut" cx={TRUNK} cy={MID} r={working ? 5.75 : 7.5} />
    {working ? <circle className="node" cx={TRUNK} cy={MID} r={3} /> : <Merge />}
  </svg>
}

// Under a pinned card: the block's line carries on past the card to the rows below it.
export const TrunkOn = () => <span className="trunk-on" aria-hidden="true" />
