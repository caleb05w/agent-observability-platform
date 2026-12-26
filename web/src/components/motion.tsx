// Motion pieces shared by every area. The curve and the three durations are the page's motion tokens (base.css:
// --ease-out, --dur-1/2/3), repeated here for motion that runs from JS; keep the two in step.
// Nothing here animates on the 1.5s refresh: things animate once when they arrive and once when they leave.
import { useRef } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'

export const EASE = [0.23, 1, 0.32, 1] as const // --ease-out
export const EASE_CSS = `cubic-bezier(${EASE.join(',')})`
export const DUR = { out: 100, state: 150, fold: 220 } as const // ms: --dur-1 (leaving), --dur-2 (state changes, menus), --dur-3 (unfolding)
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const IN = { duration: DUR.fold / 1000, ease: EASE }
const OUT = { duration: DUR.state / 1000, ease: EASE }
export const POP_IN = { duration: DUR.state / 1000, ease: EASE }
export const POP_OUT = { duration: DUR.out / 1000, ease: EASE }

/** A block that unfolds (height + fade) when it arrives and folds away when it leaves. Use inside <Rows> or <Appear>.
 *  `slide`: an agent row also comes down from above while it opens, pushing the rows below it down (board #55). */
export function Fold({ children, slide }: { children: React.ReactNode; slide?: boolean }) {
  const reduce = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  const hid = reduce ? { opacity: 0 } : slide ? { opacity: 0, height: 0, transform: 'translateY(-8px)' } : { opacity: 0, height: 0 }
  const shown = reduce ? { opacity: 1 } : slide ? { opacity: 1, height: 'auto', transform: 'translateY(0px)' } : { opacity: 1, height: 'auto' }
  // Clip only while the height is moving, so focus rings and hover backgrounds are never cut at rest.
  // At rest a row keeps no transform, so it never makes a stacking context of its own.
  const clip = (on: boolean) => () => { ref.current?.classList.toggle('folding', on); if (!on && slide && ref.current) ref.current.style.transform = '' }
  return (
    <m.div ref={ref} className="fold" initial={hid} animate={shown} exit={{ ...hid, transition: OUT }} transition={IN}
      onAnimationStart={clip(true)} onAnimationComplete={clip(false)}>{children}</m.div>
  )
}

/** A list whose items come and go (each item a keyed <Fold>). Items already there on first paint don't animate. */
export function Rows({ children }: { children: React.ReactNode }) {
  return <AnimatePresence initial={false}>{children}</AnimatePresence>
}

/** One block that may or may not be there: unfolds when its data arrives, folds when it goes. Pass the block or null. */
export function Appear({ children }: { children: React.ReactNode }) {
  return <AnimatePresence initial={false}>{children ? <Fold key="a">{children}</Fold> : null}</AnimatePresence>
}

/** A menu that grows out of its button (set transform-origin in CSS) and leaves a little faster than it came. */
export function Pop({ open, children, ...rest }: { open: boolean; children: React.ReactNode; className?: string; id?: string; role?: string }) {
  const reduce = useReducedMotion()
  const hid = reduce ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.97)' }
  const shown = reduce ? { opacity: 1 } : { opacity: 1, transform: 'scale(1)' }
  return (
    <AnimatePresence>
      {open && <m.div {...rest} initial={hid} animate={shown} exit={{ ...hid, transition: POP_OUT }} transition={POP_IN}>{children}</m.div>}
    </AnimatePresence>
  )
}
