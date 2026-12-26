// Builds the static live-map mockup (index.html) from real frozen session data, the page's own Central icon sprite,
// its Geist font and app icons. Run: node build.mjs
import fs from 'fs'
const DECK = '/Users/caleb/.claude/mods/subagent-deck'
const here = new URL('.', import.meta.url).pathname
const svgSrc = fs.readFileSync(DECK + '/web/src/icons/svgs.ts', 'utf8')
const SVGS = JSON.parse(svgSrc.slice(svgSrc.indexOf('{'), svgSrc.lastIndexOf('}') + 1))
const b64 = p => fs.readFileSync(p).toString('base64')
const font = b64(DECK + '/web/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')
const t3 = b64(DECK + '/live/app-icons/t3.png')
const figma = b64(DECK + '/live/app-icons/figma.png')
const sess = id => JSON.parse(fs.readFileSync(`${DECK}/live/sessions/${id}.json`, 'utf8'))
const LIVE = sess('1dcfdf76-44eb-4557-8237-2f48a4dbad18'), ALARA = sess('e1a9f947-2729-471e-b7c0-4273f036744a'), MV2 = sess('5cbf0c13-8220-4407-8f00-5520ec0c40d4')
const run = (s, id) => Object.values(s.runs).find(r => r.id === id)
const sum = (s, k) => Object.values(s.runs).reduce((a, r) => a + (r[k] || 0), 0)
const MODEL = { 'claude-opus-5-5': 'Opus 5.5', 'claude-fable-5-2': 'Fable 5.2', 'claude-haiku-5-5': 'Haiku 5.5' }
// What the opened card shows, from the run's own record: when it started, how long it ran, effort, memory, its request,
// and one lane per kind of work (the live page's Lanes part: same order, labels and joining of close slices).
const ACTS = ['thinking', 'designing', 'checking', 'researching', 'building', 'running', 'delegating', 'asking']
const VERB = { thinking: 'Thinking', researching: 'Researching', designing: 'Designing', checking: 'Checking', building: 'Building', running: 'Commands', delegating: 'Handing off', asking: 'Waiting on you' }
const dur = ms => { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return s + 's'; const m = Math.floor(s / 60); if (m < 10) return m + 'm ' + String(s % 60).padStart(2, '0') + 's'; if (m < 60) return m + 'm'; return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm' }
const clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const detail = r => {
  const segs = (r.segments || []).filter(s => s.end > s.start).sort((a, b) => a.start - b.start)
  const end = Math.max(r.nowAt || 0, ...segs.map(s => s.end)), s0 = Math.min(r.startedAt || end, ...segs.map(s => s.start)), span = Math.max(1000, end - s0)
  const lanes = {}
  for (const s of segs) {
    const a = ACTS.includes(s.act) ? s.act : ACTS.includes(s.key) ? s.key : 'running'
    const l = lanes[a] || (lanes[a] = { act: a, label: VERB[a], bars: [], ms: 0, tokens: 0 })
    l.ms += s.end - s.start; l.tokens += s.tokens || 0
    const left = (s.start - s0) / span * 100, right = (s.end - s0) / span * 100, last = l.bars[l.bars.length - 1]
    if (last && left - last[1] < 3) last[1] = right; else l.bars.push([left, right])
  }
  const asks = r.asks || []
  return { started: r.startedAt ? clock(r.startedAt) : '', ran: r.startedAt ? dur(end - r.startedAt) : '', effort: r.effort || '', memory: r.context ? Math.round(r.context.used / r.context.window * 100) + '% full' : '',
    request: asks.length ? asks[asks.length - 1].title : '', past: Math.max(0, asks.length - 1),
    lanes: ACTS.filter(a => lanes[a]).map(a => ({ ...lanes[a], ms: dur(lanes[a].ms), bars: lanes[a].bars.map(b => [+b[0].toFixed(2), +(b[1] - b[0]).toFixed(2)]) })) }
}
// A helper row: real title/model/tokens/cost; `done`/`step` freeze the moment shown (working vs finished, ring, current step).
const h = (s, id, done, step, role) => { const r = run(s, id); return { id, title: r.short || r.label, model: MODEL[r.model], tokens: r.tokens, usd: r.usd, total: r.plan.length, done: done ? r.plan.length : step, finished: done, now: done ? null : r.plan[step], role, d: detail(r) } }
const m = (s, title, n, ringDone, ringTotal) => { const r = run(s, 'main'); return { id: s.sessionId + ':main', title, model: MODEL[r.model], tokens: r.tokens, usd: r.usd, n, done: ringDone, total: ringTotal, d: detail(r) } }
const DATA = {
  sessions: [
    { main: m(LIVE, 'Rework Agent Observability UI', 1, 2, 4), helpers: [h(LIVE, 'a22483a5db10e4f72', false, 4, 'designing')] },
    { main: m(ALARA, 'Find Alara Enactus website', 6, 2, 3), helpers: [
      h(ALARA, 'ad7811d6632df3306', false, 2, null), h(ALARA, 'a8fa834743e36bb49', false, 2, null), h(ALARA, 'a1eedb1e2bc9b99c4', false, 4, null),
      h(ALARA, 'ae92fb23234557d57', true, 0, 'building'), h(ALARA, 'af1747bf0072f5f30', true, 0, 'researching'), h(ALARA, 'ad707f5a008794f9b', true, 0, 'researching')] },
    { main: m(MV2, 'main v2', 5, 1, 2), helpers: [
      h(MV2, 'a7c8fcd5422314d94', false, 2, 'checking'), h(MV2, 'ac797f2a9951967e9', false, 6, 'researching'), h(MV2, 'a66663b0595c6f51f', false, 4, 'researching'),
      h(MV2, 'a0a05885612191909', true, 0, 'researching'), h(MV2, 'aaf8a49bb18ef2485', true, 0, 'researching')] },
  ],
  totals: { usd: [LIVE, ALARA, MV2].reduce((a, s) => a + sum(s, 'usd'), 0), tokens: [LIVE, ALARA, MV2].reduce((a, s) => a + sum(s, 'tokens'), 0) },
  tasks: [
    { time: '3:01 PM', text: 'yes, build mockup first', state: 'working', agents: [{ d: 0, title: 'Main conversation', model: 'Opus 5.5' }, { d: 1, title: 'Design: live map layout', model: 'Opus 5.5', role: 'designing' }] },
    { time: '5:38 PM', text: 'find the alara enactus website. find the chat aswell which had context', state: 'done', agents: [{ d: 0, title: 'Main conversation', model: 'Fable 5.2' }, { d: 1, title: 'Research: Alara build chats', model: 'Opus 5.5', role: 'researching' }, { d: 1, title: 'Research: Alara Enactus site', model: 'Opus 5.5', role: 'researching' }] },
  ],
  moreTasks: 3,
}
const icons = ['m_claude', 'settings', 'grabber', 'dchev', 'chev', 'progress', 'check', 'designing', 'building', 'researching', 'checking', 'plugin', 'up', 'thinking', 'running', 'delegating', 'asking']
const sprite = icons.map(n => `<symbol id="i-${n}" viewBox="${SVGS[n].viewBox}">${SVGS[n].inner}</symbol>`).join('') + `<symbol id="i-checkb" viewBox="0 0 24 24">${SVGS.check.inner.replace('stroke-width="1.5"', 'stroke-width="2.6"')}</symbol>`
let html = fs.readFileSync(here + 'template.html', 'utf8')
html = html.replace('/*FONT*/', font).replace('<!--SPRITE-->', `<svg width="0" height="0" style="position:absolute">${sprite}</svg>`)
  .replace('/*DATA*/', JSON.stringify(DATA)).replaceAll('%T3%', t3).replaceAll('%FIGMA%', figma)
fs.writeFileSync(here + 'index.html', html)
console.log('ok', DATA.totals)
