// Who spent a session's cost: main gets whatever is left after subagents and the background helper, so the lines
// always add up to the total.
import type { Model } from './tree'

export function costSplit(m: Model, total: number) {
  const sum = (list: Model['runs']) => list.reduce((a, r) => a + (r.costKnown === false ? 0 : r.usd ?? 0), 0)
  const subUsd = sum(m.tree.filter(r => !m.roots.includes(r))) + m.removed.usd, triUsd = m.triage ? sum([m.triage]) : 0
  return { subUsd, triUsd, mainUsd: Math.max(0, total - subUsd - triUsd) }
}
