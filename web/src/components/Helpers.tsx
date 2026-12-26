// Saved helpers with their on/off switch.
import { memo } from 'react'
import { deck as d_, useDeckOn } from '../data/store'
import { plural } from '../lib/format'
import { Section } from './Section'

// A switch shows the wanted state until the mod confirms it, or gives up after this long.
const TOGGLE_TIMEOUT_MS = 6000

export const Helpers = memo(function Helpers() {
  const deck = useDeckOn(() => [d_.snap])
  const helpers = deck.snap?.helpers ?? []
  if (!helpers.length) return null
  return (
    <Section k="helpers" title="Saved helpers">
      <div>
        {helpers.map(h => {
          const t = deck.toggling.get(h.name)
          if (t && (t.on === h.isOn || Date.now() - t.at > TOGGLE_TIMEOUT_MS)) deck.toggling.delete(h.name)
          const on = deck.toggling.get(h.name)?.on ?? h.isOn
          const tags = [h.swarm && 'swarm', h.model, h.notes?.length && plural(h.notes.length, 'note', 'notes'), h.uses && `used ${h.uses}×`].filter(Boolean)
          return (
            <div key={h.name} className="hlp">
              <div className="name">{h.name}</div>
              <div className="tags">{tags.join(' · ')}</div>
              <div className="sw"><button className="tog" role="switch" aria-checked={!!on} aria-label={h.name} onClick={() => deck.toggleHelper(h.name, !!on)} /></div>
            </div>
          )
        })}
      </div>
    </Section>
  )
})
