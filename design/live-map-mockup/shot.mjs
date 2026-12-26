import { createRequire } from 'module'
const require = createRequire('/Users/caleb/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/')
const { chromium } = require('playwright-core')
const dir = new URL('.', import.meta.url).pathname
const HOVER = '.row[data-id="a1eedb1e2bc9b99c4"]'
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const open = async scale => { const p = await b.newPage({ viewport: { width: 550, height: 1000 }, deviceScaleFactor: scale, colorScheme: 'light' }); p.on('pageerror', e => console.log('ERR', e.message)); await p.goto('file://' + dir + 'index.html'); await p.waitForTimeout(400); return p }
const p = await open(2)
console.log(await p.evaluate(() => JSON.stringify({ doc: document.documentElement.scrollWidth, gearRight: Math.round(document.querySelector('.gear').getBoundingClientRect().right) })))
await p.screenshot({ path: dir + 'still-1-working.png', fullPage: true })
const bb = await p.locator(HOVER).boundingBox()
await p.mouse.move(bb.x + 200, bb.y + 18); await p.waitForTimeout(700)
await p.screenshot({ path: dir + 'still-2-hover.png', fullPage: true })
// 3x zoom on the gutter in the hover state: the working row above, the hovered row, two finished rows below.
const z = await open(3)
const zb = await z.locator(HOVER).boundingBox()
await z.mouse.move(zb.x + 400, zb.y + 18); await z.waitForTimeout(700)
await z.screenshot({ path: dir + 'still-4-zoom.png', clip: { x: 12, y: zb.y - 44, width: 150, height: 36 * 4 + 16 } })
// Round 5: the flat card. Hover on a working helper; pinned on an orchestrator.
const c = await open(2)
const cb = await c.locator(HOVER).boundingBox()
await c.mouse.move(cb.x + 200, cb.y + 18); await c.waitForTimeout(700)
await c.screenshot({ path: dir + 'still-5-card-hover.png', fullPage: true })
await c.mouse.move(2, 2); await c.waitForTimeout(200)
const ob = await c.locator('.row.orch[data-sess="2"]').boundingBox()
await c.mouse.click(ob.x + 200, ob.y + 18); await c.mouse.move(2, 2); await c.waitForTimeout(400)
await c.screenshot({ path: dir + 'still-6-card-pinned.png', fullPage: true })
await c.keyboard.press('Escape'); await c.waitForTimeout(200)
console.log('after Esc, cards:', await c.locator('.card').count())
await b.close()
