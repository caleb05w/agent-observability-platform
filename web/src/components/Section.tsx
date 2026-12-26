// A page section (board #72, #73): its title as a plain label with a leading chevron (› closed, ⌄ open: the same
// chevron turned a quarter, panel.css; Vercel's "Build Logs" header), then its content in one white card panel. Clicking the title, or Enter on it, collapses or
// expands the panel; the choice is remembered per section (deck.secOpen). Column labels show only while it is open.
import { useDeckOn } from '../data/store'
import { Icon } from '../icons/Icon'
import { Appear } from './motion'

export function SecHead({ k, title, count, cols }: { k: string; title: string; count?: React.ReactNode; cols?: React.ReactNode }) {
  const deck = useDeckOn(() => [])
  const open = deck.secOpen(k)
  return <div className="head">
    <h2><button className="sec-t" aria-expanded={open} aria-controls={'sec-p-' + k} onClick={() => deck.toggleSec(k)}>
      <span className="sec-cv"><Icon name="chev" /></span>{title}{count != null && count !== '' ? <em>{count}</em> : null}
    </button></h2>
    {open && cols}
  </div>
}

// The panel under a SecHead: shown while its section is open.
export function SecPanel({ k, children, className, id }: { k: string; children: React.ReactNode; className?: string; id?: string }) {
  const deck = useDeckOn(() => [])
  return <Appear>{deck.secOpen(k) && <div className={'panel' + (className ? ' ' + className : '')} id={id ?? 'sec-p-' + k}>{children}</div>}</Appear>
}

export function Section({ k, title, count, cols, id, className, children }: {
  k: string; title: string; count?: React.ReactNode; cols?: React.ReactNode; id?: string; className?: string; children: React.ReactNode
}) {
  return <section className={'sec' + (className ? ' ' + className : '')} id={id}>
    <SecHead k={k} title={title} count={count} cols={cols} />
    <SecPanel k={k}>{children}</SecPanel>
  </section>
}
