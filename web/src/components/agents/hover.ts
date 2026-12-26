// Which agent row the pointer is on (its line lights up, the others step back) and, after a short wait, whose card
// floats under it. Kept apart from the deck so a hover never refetches or touches saved state.
import { useSyncExternalStore } from 'react'

// The card opens after the pointer rests this long on a row.
export const HOVER_MS = 300

type State = { id: string | null; blk: string | null; card: { id: string; list: string; top: number; inset: number } | null }
let state: State = { id: null, blk: null, card: null }
const subs = new Set<() => void>()
const set = (s: State) => { state = s; for (const f of subs) f() }
let timer = 0

export const hover = {
  get: () => state,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
  // The pointer reached a row of `list`: light it now, open its card after HOVER_MS.
  enter(list: string, row: HTMLElement) {
    const id = row.dataset.run!
    if (state.id === id) return
    clearTimeout(timer)
    set({ id, blk: row.dataset.blk ?? null, card: null })
    timer = window.setTimeout(() => {
      if (state.id !== id || !row.isConnected) return
      const box = (row.closest('.rows[id]') ?? row.closest('.rows'))?.getBoundingClientRect(), r = row.getBoundingClientRect()
      set({ ...state, card: { id, list, top: r.bottom - (box?.top ?? 0) + 4, inset: Number(row.dataset.inset) || 0 } })
    }, HOVER_MS)
  },
  clear() { clearTimeout(timer); if (state.id || state.card) set({ id: null, blk: null, card: null }) },
}
export const useHover = () => useSyncExternalStore(hover.subscribe, hover.get)

// Light the map's rows on the DOM (board #56): the pinned row's block, else the hovered row's, keeps its line strong
// (.blk-on); the pinned or hovered row, or every row of a lit orchestrator's tree, gets .hov. React leaves these two
// classes alone, so Agents calls this after each of its renders and on every hover change, and a hover re-renders
// nothing.
export function paintLit(list: HTMLElement | null) {
  if (!list) return
  const rows = [...list.querySelectorAll<HTMLElement>('.row.map[data-run]')]
  const sel = rows.find(r => r.classList.contains('sel'))
  const selBlk = sel?.dataset.blk ?? null
  const litBlk = selBlk ?? state.blk
  const litId = sel?.dataset.run ?? state.id
  const wholeTree = !!litBlk && litId === litBlk
  for (const r of rows) {
    const blk = r.dataset.blk ?? null, isSel = r === sel
    r.classList.toggle('hov', isSel || (!selBlk && state.id === r.dataset.run) || (wholeTree && blk === litBlk))
    r.classList.toggle('blk-on', !!litBlk && blk === litBlk)
  }
}
