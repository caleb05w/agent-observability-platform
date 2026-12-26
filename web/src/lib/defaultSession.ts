// The session a page opened without one in its link (no #id) shows: the chat that last did real work.
// Not the newest file: every open session rewrites its file every 2 seconds, so that pick was random and
// switched between polls (you looked at one chat's agents and saw another's). The store keeps the pick.
type Pickable = { id: string; parentId?: string; updatedAt: number; day?: { last?: number } }

export function defaultSession<S extends Pickable>(sessions: S[]): S | undefined {
  const last = (s: S) => s.day?.last ?? 0
  return sessions.filter(s => s.id !== 'all' && !s.parentId)
    .sort((a, b) => last(b) - last(a) || b.updatedAt - a.updatedAt)[0]
}
