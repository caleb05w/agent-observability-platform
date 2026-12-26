// A session's project icon (board #60): the project's own favicon or app icon, found by the server in its folder,
// as T3 Code shows it. Until it has loaded, or when the project has none, `fallback` shows instead (the grey dot).
// All sessions ("all") gets the agent-guide project's icon from the server (board #67).
import { useEffect, useState } from 'react'

const known = new Map<string, boolean>() // session id -> has an icon (one request per session per page load)
const waiting = new Map<string, Set<() => void>>()
const src = (id: string) => '/api/project-icon?id=' + encodeURIComponent(id)

function load(id: string, done: () => void) {
  if (known.has(id)) return
  const subs = waiting.get(id)
  if (subs) { subs.add(done); return }
  waiting.set(id, new Set([done]))
  const img = new Image()
  const end = (ok: boolean) => { known.set(id, ok); waiting.get(id)?.forEach(f => f()); waiting.delete(id) }
  img.onload = () => end(img.naturalWidth > 0)
  img.onerror = () => end(false)
  img.src = src(id)
}

// true = the session has an icon, false = it has none, undefined = not known yet.
export function useProjectIcon(id?: string) {
  const [, tick] = useState(0)
  useEffect(() => { if (id) load(id, () => tick(n => n + 1)) }, [id])
  return id ? known.get(id) : false
}

export function ProjectIcon({ id, wrap, fallback }: { id?: string; wrap?: string; fallback: React.ReactNode }) {
  if (!useProjectIcon(id)) return <>{fallback}</>
  const img = <img className="pjic" src={src(id!)} alt="" draggable={false} />
  return wrap ? <span className={wrap}>{img}</span> : img
}
