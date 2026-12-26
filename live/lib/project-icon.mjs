// A session's project icon (board #60), found the way T3 Code does: the project's own favicon or app icon in its
// folder. The folder is the session's last working folder, walked up to its repo or AGENTS.md root. Only image files
// inside that folder are ever served; a found icon is re-checked when its file changes.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { sessionCwd } from './orchestration.mjs'

const NAMES = ['favicon.svg', 'favicon.png', 'favicon.ico', 'icon.svg', 'icon.png', 'logo.svg', 'logo.png', 'apple-touch-icon.png']
const DIRS = ['', 'public', 'static', 'assets', 'app', 'src/app', 'src']
export const TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
const MAX_BYTES = 1 << 20
const MISS_MS = 60_000 // a folder with no icon is searched again after this long

// The project folder: the nearest folder at or above the working folder (up to your home folder) holding .git or
// AGENTS.md; else the working folder itself.
export function projectRoot(cwd) {
  if (!cwd) return null
  const home = homedir()
  for (let d = cwd; ; d = dirname(d)) {
    if (existsSync(join(d, '.git')) || existsSync(join(d, 'AGENTS.md'))) return d
    if (d === home || dirname(d) === d) return cwd
  }
}

// `file` when it is an image file of a known type inside `root` (links resolved), else null.
export function insideImage(root, file) {
  try {
    const r = realpathSync(root), f = realpathSync(file)
    if (!f.startsWith(r + sep) || !TYPES[extname(f).toLowerCase()]) return null
    const st = statSync(f)
    return st.isFile() && st.size > 0 && st.size <= MAX_BYTES ? f : null
  } catch { return null }
}

// The href of <link rel="icon"> (or "shortcut icon") in an index.html, resolved against its folder.
function linkedIcon(root, dir) {
  const html = join(root, dir, 'index.html')
  let text
  try { text = readFileSync(html, 'utf8').slice(0, 64 << 10) } catch { return null }
  for (const m of text.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0]
    if (!/\brel\s*=\s*["']?(?:shortcut\s+)?icon\b/i.test(tag)) continue
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    if (!href || /^[a-z]+:|^\/\//i.test(href)) continue // data: and remote icons are not files here
    const path = href.split(/[?#]/)[0]
    // "/favicon.svg" in a Vite or Next app means the public/ folder; try it there and beside the page.
    const tries = path.startsWith('/') ? [join(root, 'public', path), join(root, dir, path), join(root, path)] : [resolve(root, dir, path)]
    for (const t of tries) { const f = insideImage(root, t); if (f) return f }
  }
  return null
}

export function findIcon(root) {
  if (!root) return null
  for (const d of DIRS) for (const n of NAMES) { const f = insideImage(root, join(root, d, n)); if (f) return f }
  return linkedIcon(root, '') ?? linkedIcon(root, 'public')
}

const cache = new Map() // root -> { file, mtime, at }
export function iconForRoot(root) {
  if (!root) return null
  const hit = cache.get(root)
  if (hit) {
    if (hit.file) { try { if (statSync(hit.file).mtimeMs === hit.mtime) return hit.file } catch {} }
    else if (Date.now() - hit.at < MISS_MS) return null
  }
  const file = findIcon(root)
  let mtime = 0
  try { if (file) mtime = statSync(file).mtimeMs } catch {}
  cache.set(root, { file, mtime, at: Date.now() })
  return file
}

// All sessions ("all") shows the agent-guide project's icon (board #67). DECK_ALL_ICON_DIR points it at another folder.
const allRoot = () => process.env.DECK_ALL_ICON_DIR || join(homedir(), 'Documents', 'github', 'agent-guide')

// The icon to serve for a session: { body, type }, or null.
export function sessionIcon(sessionId) {
  const root = sessionId === 'all' ? allRoot() : projectRoot(sessionCwd(sessionId))
  const file = iconForRoot(root)
  if (!file || !insideImage(root, file)) return null
  try { return { body: readFileSync(file), type: TYPES[extname(file).toLowerCase()] } } catch { return null }
}
