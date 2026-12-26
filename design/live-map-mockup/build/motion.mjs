// Motion proof: feeds All sessions a changing fixture (a helper arrives, then another finishes and its cost rolls),
// records a video and grabs frames of each moment.
import { createRequire } from 'module'
import fs from 'fs'
const require = createRequire('/Users/caleb/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/')
const { chromium } = require('playwright-core')
const dir = new URL('.', import.meta.url).pathname, fx = dir + 'fixture-rich/'
const key = u => { const x = new URL(u); return (x.pathname + x.search).replace(/[^a-z0-9]+/gi, '_').slice(0, 180) + '.json' }
const NOW = Number(fs.readFileSync(fx + 'now.txt', 'utf8'))
let frame = 0
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const ctx = await b.newContext({ viewport: { width: 550, height: 760 }, deviceScaleFactor: 2, colorScheme: 'light' })
const p = await ctx.newPage()
p.on('pageerror', e => console.log('ERR', e.message))
await p.addInitScript(`{ const dn = Date.now.bind(Date); const off = ${NOW} - dn(); Date.now = () => dn() + off; }`)
await p.routeWebSocket(/api\/ws/, () => {})
await p.route('**/api/**', async r => {
  const u = r.request().url()
  if (r.request().method() !== 'GET' || u.includes('/api/build')) return r.fulfill({ status: 200, body: '{}' })
  if (u.includes('/api/session?id=all')) return r.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(fx + `motion-${frame}.json`) })
  if (u.includes('/api/sessions')) { const s = JSON.parse(fs.readFileSync(fx + key(u))); s.sessions.forEach(x => x.updatedAt += frame * 1000); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(s) }) }
  const f = fx + key(u)
  return r.fulfill({ status: 200, contentType: 'application/json', body: fs.existsSync(f) ? fs.readFileSync(f) : 'null' })
})
await p.goto('http://localhost:4791/#all')
await p.waitForTimeout(3000)
const clip = async () => { const bb = await p.locator('.row.map.orch').nth(2).boundingBox(); return { x: 0, y: bb.y - 8, width: 550, height: 36 * 4 + 24 } }
const strip = async (name, n = 6, gap = 70) => { const c = await clip(); for (let i = 0; i < n; i++) { await p.screenshot({ path: `${dir}motion-${name}-${i}.png`, clip: c }); await p.waitForTimeout(gap) } }
await p.screenshot({ path: dir + 'motion-0-rest.png', clip: await clip() })
// A real-time screencast of the whole run (frames saved, then made into a video with ffmpeg).
const cdp = await ctx.newCDPSession(p)
fs.rmSync(dir + 'cast', { recursive: true, force: true }); fs.mkdirSync(dir + 'cast')
let n = 0; const t0 = Date.now(); const times = []
cdp.on('Page.screencastFrame', async f => { fs.writeFileSync(`${dir}cast/${String(n).padStart(4, '0')}.jpg`, Buffer.from(f.data, 'base64')); times.push(Date.now() - t0); n++; await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) })
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 })
// 1: a helper arrives (row slides in, pushes the others down, its stroke draws in).
frame = 1
await p.waitForFunction(() => document.querySelectorAll('.row.map').length >= 11, null, { polling: 'raf', timeout: 8000 })
const m1 = Date.now() - t0
await p.waitForTimeout(600)
await p.waitForTimeout(1500)
// 2: a helper finishes (check pops in, stroke turns solid, the orchestrator's cost rolls).
frame = 2
await p.waitForFunction(() => document.querySelectorAll('.row.map.sub.done').length >= 3, null, { polling: 'raf', timeout: 8000 })
const m2 = Date.now() - t0
await p.waitForTimeout(600)
await p.waitForTimeout(1500)
// 3: hover a row, then pin it.
const row = p.locator('.row.map.sub.working').last(); const rb = await row.boundingBox()
await p.mouse.move(rb.x + 260, rb.y + 18); await p.waitForTimeout(250)
for (let i = 0; i < 5; i++) { await p.screenshot({ path: `${dir}motion-3-hover-${i}.png` }); await p.waitForTimeout(50) }
await p.mouse.click(rb.x + 260, rb.y + 18)
for (let i = 0; i < 5; i++) { await p.screenshot({ path: `${dir}motion-4-pin-${i}.png` }); await p.waitForTimeout(50) }
await p.keyboard.press('Escape'); await p.waitForTimeout(800)
await cdp.send('Page.stopScreencast'); fs.writeFileSync(dir + 'cast/times.json', JSON.stringify({ times, m1, m2 }))
await ctx.close(); await b.close()
console.log('done')
