// MCP servers: every server this session used. Ones in use now at full strength, the rest greyed with when they were last used.
import { useDeck } from '../data/store'
import { Icon, AppIcon } from '../icons/Icon'
import { tok, clock, MINUTE } from '../lib/format'
import { serverColor, serverIcon, serverLabel } from '../lib/servers'
import type { Model } from '../lib/tree'
import { Appear, Fold, Rows } from './motion'
import { Logo, ShowMore } from './common'
import { MEM_TOP } from './ProjectMemory'

// A server counts as in use (full strength, share bar) when this session called it within this long.
const IN_USE_MS = 30 * MINUTE

function ServerIcon({ name }: { name: string }) {
  const i = serverIcon(name)
  if ('claude' in i) return <Logo r={{ model: 'claude' }} />
  return 'app' in i ? <AppIcon app={i.app} /> : <Icon name={i.icon} />
}

export function McpServers({ m, show }: { m: Model; show: boolean }) {
  const deck = useDeck()
  const snap = m.snap
  const now = snap.updatedAt ?? Date.now()
  const calls: Record<string, number> = {}
  for (const r of m.runs) for (const [name, n] of Object.entries(r.mcp ?? {})) calls[name] = (calls[name] ?? 0) + n
  const tokens = (name: string) => snap.serverTokens?.[name] ?? 0
  const allTok = Math.max(1, m.runs.reduce((a, r) => a + (r.tokens ?? 0), 0))
  // Calls count the whole session (from its records).
  const hist = deck.mcpRows
  const byName = new Map(hist.map(x => [x.server, x]))
  const names = [...new Set([...Object.keys(snap.serverTokens ?? {}), ...Object.keys(calls)])]
  names.sort((a, b) => tokens(b) - tokens(a) || (calls[b] ?? 0) - (calls[a] ?? 0))
  const all = [...new Set([...names, ...hist.map(x => x.server)])]
  const isActive = (name: string) => (calls[name] ?? 0) > 0 && (byName.get(name)?.lastAt ?? now) > now - IN_USE_MS
  // The records count every call and each tool, so their total is shown whenever they have the server (the tool rows
  // add up to it); the live count only stands in for a server the records don't have yet.
  const totalCalls = (name: string) => byName.get(name)?.calls ?? calls[name] ?? 0
  all.sort((a, b) => Number(isActive(b)) - Number(isActive(a)) || tokens(b) - tokens(a) || totalCalls(b) - totalCalls(a))
  return <Appear>{show && all.length > 0 && (
    <section className="sec">
      <div className="head"><h2>MCP servers</h2><span className="c-share">Share of tokens</span><span className="c-calls">Calls</span><span className="c-tok">Tokens</span></div>
      <div id="servers"><Rows key={snap.sessionId}>
        {all.flatMap(name => {
          const h = byName.get(name), on = isActive(name), t = tokens(name)
          const tools = h?.tools ?? [], key = 'mcp:' + name
          const fold = tools.length > 0, open = fold && deck.isOpen(key), more = !!deck.memMore[key]
          const toggle = fold ? {
            tabIndex: 0, role: 'button', 'aria-expanded': open,
            onClick: () => deck.toggleFold(key),
            onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); deck.toggleFold(key) } },
          } : {}
          const items = [
            <Fold key={name}><div className={'srv' + (on ? '' : ' past') + (fold ? ' parent' : '') + (open ? ' open' : '')} {...toggle}>
              <div className="who"><div className="lead">{fold
                ? <span className="lg"><ServerIcon name={name} /><span className="cv"><Icon name="chev" /></span></span>
                : <ServerIcon name={name} />}</div><b>{serverLabel(name)}</b>{on || !h ? null : <span className="when">{clock(h.lastAt)}</span>}</div>
              <div className="share">{on && t ? <i style={{ '--c': serverColor(name), width: `${Math.min(100, t / allTok * 100).toFixed(1)}%` } as React.CSSProperties} /> : null}</div>
              <div className="num c-pct">{t ? (t / allTok * 100 < 1 ? '<1%' : Math.round(t / allTok * 100) + '%') : '—'}</div>
              <div className="num c-calls">{totalCalls(name).toLocaleString('en-US')}</div>
              <div className="num c-tok">{t ? tok(t) : '—'}</div>
            </div></Fold>,
          ]
          if (!open) return items
          for (const x of tools.slice(0, more ? Infinity : MEM_TOP)) items.push(
            <Fold key={key + ':' + x.name}><div className={'srv tool' + (on ? '' : ' past')}>
              <div className="who"><div className="lead"><span className="g" /></div><b>{x.name}</b></div>
              <div className="share" />
              <div className="num c-pct" />
              <div className="num c-calls">{x.n.toLocaleString('en-US')}</div>
              <div className="num c-tok" />
            </div></Fold>,
          )
          if (tools.length > MEM_TOP) items.push(
            <Fold key={key + '\u0000more'}><div className="srv-more"><span className="g" />
              <ShowMore open={more} hiddenCount={tools.length - MEM_TOP} onToggle={() => deck.toggleMemMore(key)} />
            </div></Fold>,
          )
          return items
        })}
      </Rows></div>
    </section>
  )}</Appear>
}
