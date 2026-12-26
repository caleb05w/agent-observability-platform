// Before/after stills of the live page, fed from one recorded set of API answers so both sides show the same data.
// node shots.mjs record   -> records /api answers to fixture/ while taking shots
// node shots.mjs <prefix> -> replays fixture/ and saves <prefix>-*.png
import { createRequire } from 'module'
import fs from 'fs'
const require = createRequire('/Users/caleb/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/')
const { chromium } = require('playwright-core')
const dir = new URL('.', import.meta.url).pathname
const mode = process.argv[2] || 'after'
const record = mode === 'record'
const prefix = (record ? 'before' : mode) + (process.env.FX ? '-rich' : '')
const fx = dir + (process.env.FX || 'fixture') + '/'
fs.mkdirSync(fx, { recursive: true })
const key = u => { const x = new URL(u); return (x.pathname + x.search).replace(/[^a-z0-9]+/gi, '_').slice(0, 180) + '.json' }
const NOW = Number(fs.existsSync(fx + 'now.txt') ? fs.readFileSync(fx + 'now.txt', 'utf8') : Date.now())
if (record) fs.writeFileSync(fx + 'now.txt', String(NOW))
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const open = async (hash) => {
  const ctx = await b.newContext({ viewport: { width: 550, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'light' })
  const p = await ctx.newPage()
  p.on('pageerror', e => console.log('ERR', e.message)); if (process.env.DBG) { p.on('console', m => console.log('CON', m.text())); p.on('requestfailed', r => console.log('FAIL', r.url(), r.failure()?.errorText)); p.on('requestfinished', r => console.log('OK', r.url())) }
  await p.addInitScript(`{ const N = ${NOW}; const dn = Date.now.bind(Date); const off = N - dn(); Date.now = () => dn() + off; }`)
  try { await p.routeWebSocket(/api\/ws/, ws => {}) } catch (e) { console.log('WSERR', e.message) }
  await p.route('**/api/**', async r => {
    const u = r.request().url(), f = fx + key(u)
    if (r.request().method() !== 'GET' || u.includes('/api/build')) return r.fulfill({ status: 200, body: '{}' })
    if (record) { let res, body; try { res = await r.fetch(); body = await res.text() } catch (e) { console.log("FETCHERR", u, e.message); return r.abort() } if (!fs.existsSync(f)) fs.writeFileSync(f, body); return r.fulfill({ response: res, body }) }
    return r.fulfill({ status: 200, contentType: 'application/json', body: fs.existsSync(f) ? fs.readFileSync(f) : 'null' })
  })
  await p.goto('http://localhost:4791/' + hash)
  await p.waitForTimeout(3500); if (process.env.DBG) console.log(await p.evaluate(async () => { try { const r = await fetch('/api/sessions'); const t = await r.text(); return r.status + ' ' + t.length + ' ' + JSON.stringify([...r.headers]) + ' ' + Date.now() } catch (e) { return 'E ' + e.message } }))
  return p
}
const shot = (p, n) => p.screenshot({ path: `${dir}${prefix}-${n}.png`, fullPage: true })
const SINGLE = process.env.SINGLE
const p = await open('#all')
await shot(p, '1-all')
// hover card / opened row: the first helper row
const pick = p.locator(process.env.ROW || '.row.map.sub.working')
const row = (await pick.count()) ? pick.nth(Number(process.env.ROWN || 1)) : p.locator('[data-run]:not([data-run="main"])').first()
if (await row.count()) {
  const bb = await row.boundingBox()
  await p.mouse.move(bb.x + 250, bb.y + bb.height / 2); await p.waitForTimeout(900)
  await shot(p, '2-hover')
  await p.mouse.move(2, 2); await p.waitForTimeout(300)
  const pin = process.env.PIN ? p.locator(process.env.PIN).first() : row
  const pb = await pin.boundingBox()
  await p.mouse.click(pb.x + 250, pb.y + pb.height / 2); await p.mouse.move(2, 2); await p.waitForTimeout(900)
  await shot(p, '3-pinned')
}
await p.close()
const c = await open('#all')
const cost = c.locator('#costb, .win-picker, .wins, [data-win]').first()
if (await cost.count()) { await cost.click(); await c.waitForTimeout(500) }
await shot(c, '4-cost-menu')
await c.close()
if (SINGLE) { const s = await open('#' + SINGLE); await shot(s, '5-single'); await s.close() }
await b.close()
