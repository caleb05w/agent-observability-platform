// The page: header, then (once a session is loaded) agents, tasks, MCP servers, project memory and saved helpers.
import { useEffect, useLayoutEffect, useState } from 'react'
import { AnimatePresence, LazyMotion, domAnimation, m } from 'motion/react'
import { POP_IN, POP_OUT } from './components/motion'
import { deck as deck_, useDeckOn } from './data/store'
import { Header } from './components/header/Header'
import { Footer } from './components/footer/Footer'
import { UsageGraph } from './components/header/UsageGraph'
import { costSplit } from './lib/cost'
import { Agents } from './components/agents/Agents'
import { MessageBalls } from './components/messages/MessageBalls'
import { Requests } from './components/Requests'
import { McpServers } from './components/McpServers'
import { ProjectMemory } from './components/ProjectMemory'
import { Helpers } from './components/Helpers'
import { Skeleton } from './components/Skeleton'
import { Tooltip, refreshTooltip } from './components/Tooltip'
import { RetryOnPoll } from './components/RetryOnPoll'

// Long enough for the last block's rise (--dur-3 + 4 × 30ms delay) to finish.
const INTRO_MS = 400

// Re-renders on your actions and when the snapshot (or what the model reads with it) changed; the sections below are
// memo components that skip when their own props and data are unchanged.
function Body() {
  const deck = useDeckOn(() => [deck_.snap, deck_.lastSnap, deck_.sessionsFor(deck_.snap ?? deck_.lastSnap), deck_.childV])
  // First paint of a session: the blocks rise in, 30ms apart. After that the class is gone and nothing replays.
  const [intro, setIntro] = useState(() => { deck.introUntil = Date.now() + INTRO_MS; return true })
  useEffect(() => { const t = setTimeout(() => setIntro(false), INTRO_MS); return () => clearTimeout(t) }, [])
  // While the body fades out because the data went away, it keeps drawing the last good data.
  const snap = deck.snap ?? deck.lastSnap
  if (!snap) return null
  const model = deck.model(snap)
  const { mainUsd } = costSplit(model, snap.totalUsd ?? 0)
  const p = deck.prefs
  return (
    <div id="body" className={intro ? 'intro' : undefined}>
      <Agents m={model} mainUsd={mainUsd} showAgents={p.agents} showChats={p.chats} />
      <MessageBalls m={model} on={p.msgAnim} />
      <Requests m={model} show={p.tasks} />
      <McpServers m={model} show={p.mcp} />
      <ProjectMemory m={model} show={p.memory} />
      <Helpers />
    </div>
  )
}

export function App() {
  const deck = useDeckOn(() => [!!deck_.snap, deck_.waiting]) // the body and header watch the data themselves
  const waiting = deck.waiting
  useLayoutEffect(refreshTooltip)
  // Skeleton and content crossfade: the one leaving is lifted out of the flow, so the page never jumps.
  const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: POP_IN }
  return <LazyMotion features={domAnimation} strict>
    <div className="page">
      <Header />
      <UsageGraph />
      <div className="empty" id="blank" hidden={!!deck.snap || waiting}>No sessions in the last 24 hours</div>
      <div className="stage">
        <AnimatePresence initial={false} mode="popLayout">
          {waiting ? <m.div key="skel" {...fade} exit={{ opacity: 0, transition: POP_OUT }}><Skeleton /></m.div>
            : deck.snap ? <m.div key="body" exit={{ opacity: 0, transition: POP_OUT }}><RetryOnPoll><Body /></RetryOnPoll></m.div> : null}
        </AnimatePresence>
      </div>
    </div>
    <Footer />
    <Tooltip />
  </LazyMotion>
}
