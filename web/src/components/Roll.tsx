// A number that rolls when it changes: each character that differs from the last value slides up into place.
// Characters already on screen at first paint, and ones that did not change, stay still, so live refreshes with the
// same value never move. A one-shot animation (WAAPI), so a row moving in the list never replays it. Off under
// reduced motion.
import { useLayoutEffect, useRef } from 'react'
import { EASE } from './motion'

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function Ch({ c, play }: { c: string; play: boolean }) {
  const el = useRef<HTMLSpanElement>(null)
  // Only on mount, and only for a character that arrived after the number's first paint.
  useLayoutEffect(() => {
    if (play && !reduced()) el.current?.animate([{ transform: 'translateY(70%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: `cubic-bezier(${EASE.join(',')})` })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={el} className="rc" aria-hidden="true">{c}</span>
}

export function Roll({ v, className }: { v: string; className?: string }) {
  const seen = useRef(false)
  const play = seen.current
  seen.current = true
  // Keyed by position + character: a changed character is a new element, so only it rolls.
  return <span className={'roll' + (className ? ' ' + className : '')} aria-label={v}>
    {[...v].map((c, i) => <Ch key={i + c} c={c} play={play} />)}
  </span>
}
