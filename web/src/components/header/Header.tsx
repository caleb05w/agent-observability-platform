// Page header (board #70, replacing #67's layout): the back button (inside a helper's session) on top; then the
// project's icon tile with, right beside it and spanning its height, the session name (the session switcher + its
// menu) over one line of facts (Tokens, Cost). Plan and Settings sit in
// the bottom bar (Footer); the click-outside and Escape handlers here close its Settings menu too.
import { useEffect, useRef } from 'react'
import { deck as d_, useDeckOn } from '../../data/store'
import { Icon } from '../../icons/Icon'
import { sessionName } from '../../lib/sessions'
import type { Session } from '../../lib/types'
import { Fold, Pop, Rows } from '../motion'
import { SessionLimit } from './Limits'
import { Totals } from './Totals'
import { ProjectIcon, useProjectIcon } from '../ProjectIcon'

// A session is Working (something is running), Idle (open, waiting on you) or Closed: [dot class, word].
const stateOf = (s?: Session | null): [string, string] => !s ? ['idle', ''] : !s.isLive ? ['idle', 'Closed'] : (s.working ?? 0) > 0 ? ['working', 'Working'] : ['live', 'Idle']
// Share of the weekly limit, e.g. "1.2%"; tokens include re-reads. A session's share includes the T3 helpers it started.
const weekOf = (s?: Session) => { const p = s?.weekPctAll ?? s?.weekPct; return p == null ? '' : (p < 0.1 ? '<0.1' : p.toFixed(1)) + '%' }
// The menu and the page title name a session by its title, project, or (last resort) id.
const nameOf = (x?: Session | null) => sessionName(x) || x?.id || ''

// The big tile: the project's icon on a dark tile; with no icon, the name's first letter on a soft one.
function Tile({ id, name }: { id?: string; name: string }) {
  const has = useProjectIcon(id)
  return <span className={'hd-tile' + (has ? ' has' : '')} aria-hidden="true">
    {has ? <ProjectIcon id={id} fallback={null} /> : has === false ? [...name.trim()][0]?.toUpperCase() : null}
  </span>
}

export function Header() {
  const deck = useDeckOn(() => [d_.snap, d_.sessions])
  const { snap, sessions } = deck
  const sw = useRef<HTMLButtonElement>(null)
  const curSess = snap ? sessions.find(x => x.id === snap.sessionId) : undefined
  const parentSess = curSess?.parentId ? sessions.find(x => x.id === curSess.parentId) : undefined
  const waitingFor = deck.loadingFor && deck.loadingFor !== 'first' ? sessions.find(x => x.id === deck.loadingFor) : undefined
  const name = waitingFor ? sessionName(waitingFor) : snap ? nameOf(curSess) || snap.project || snap.sessionId : 'No sessions'

  useEffect(() => { document.title = snap ? 'Agents · ' + (nameOf(curSess) || snap.project || '') : 'Agents' })
  // Click outside a menu and its button closes it; Escape closes and returns focus to the button.
  useEffect(() => {
    const click = (e: MouseEvent) => { const t = e.target as Element
      if (!t.closest?.('.hd-sw')) deck.setMenu(false)
      if (!t.closest?.('.ft-set')) deck.setSettings(false)
      if (!t.closest?.('.costw')) deck.setCost(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (deck.menuOpen) { deck.setMenu(false); sw.current?.focus() }
      if (deck.settingsOpen) { deck.setSettings(false); document.getElementById('setb')?.focus() }
      if (deck.costOpen) { deck.setCost(false); document.getElementById('costb')?.focus() }
    }
    document.addEventListener('click', click)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('click', click); document.removeEventListener('keydown', key) }
  }, [deck])

  return (
    <header className="hd">
      <button className="back" hidden={!parentSess} aria-label={parentSess ? 'Back to ' + (sessionName(parentSess) || 'parent') : undefined} onClick={() => deck.back()}>
        {parentSess && <><Icon name="chev" /><span>{sessionName(parentSess) || 'Back'}</span></>}
      </button>
      <div className="hd-main">
      <Tile id={snap ? curSess?.id ?? snap.sessionId : undefined} name={snap ? name : ''} />
      <div className="hd-stack">
      <div className="hd-top">
      <div className="hd-sw">
        <button ref={sw} className="switch" aria-haspopup="menu" aria-expanded={deck.menuOpen}
          onClick={() => { if (sessions.length) { deck.setSettings(false); deck.setCost(false); deck.setMenu(!deck.menuOpen) } }}>
          <span className="name">{name}</span>
          <span className="grab">{sessions.length ? <Icon name="grabber" /> : null}</span>
        </button>
        <Pop open={deck.menuOpen} className="menu" role="menu">
          <SessionLimit limits={deck.limits} />
          <Rows>{sessions.filter(s => !s.parentId || s.id === snap?.sessionId).map(s => (
            <Fold key={s.id}><div className="mrow">
              <button role="menuitem" data-sid={s.id} onClick={() => deck.choose(s.id)}>
                <ProjectIcon id={s.id} fallback={<span className={'dot ' + stateOf(s)[0]} />} />
                <span className="name">{nameOf(s)}</span><span className="st-l">{stateOf(s)[1]}</span>
                <span className="num">{weekOf(s) ? <>{weekOf(s)}<span className="ofw"> of week</span></> : '—'}</span>
                <span className="tick">{s.id === snap?.sessionId ? <Icon name="check" /> : null}</span>
              </button>
              {/* Hide from the dashboard (files are kept); shows on hover or focus, in place of the week share. */}
              {s.id !== 'all' && <button className="mhide" aria-label={'Hide ' + nameOf(s)} onClick={e => { e.stopPropagation(); deck.hide(s.id) }}><Icon name="hide" /></button>}
            </div></Fold>
          ))}</Rows>
        </Pop>
      </div>
      </div>
      <div className="hd-line">
        <dl className="hd-facts">
          <Totals />
        </dl>
      </div>
      </div>
      </div>
    </header>
  )
}
