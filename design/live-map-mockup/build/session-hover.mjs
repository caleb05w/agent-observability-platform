// One still: an orchestrator row hovered in All sessions (its whole tree lit, other sessions faded; board #56).
import { createRequire } from 'module'
import fs from 'fs'
const require = createRequire('/Users/caleb/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/')
const { chromium } = require('playwright-core')
const dir = new URL('.', import.meta.url).pathname, fx = dir + 'fixture-rich/'
const key = u => { const x = new URL(u); return (x.pathname + x.search).replace(/[^a-z0-9]+/gi, '_').slice(0, 180) + '.json' }
const NOW = Number(fs.readFileSync(fx + 'now.txt', 'utf8'))
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const p = await b.newPage({ viewport: { width: 550, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'light' })
p.on('pageerror', e => console.log('ERR', e.message))
await p.addInitScript(`{ const dn = Date.now.bind(Date); const off = ${NOW} - dn(); Date.now = () => dn() + off; }`)
await p.routeWebSocket(/api\/ws/, () => {})
await p.route('**/api/**', r => { const u = r.request().url(); if (r.request().method() !== 'GET' || u.includes('/api/build')) return r.fulfill({ status: 200, body: '{}' }); const f = fx + key(u); return r.fulfill({ status: 200, contentType: 'application/json', body: fs.existsSync(f) ? fs.readFileSync(f) : 'null' }) })
await p.goto('http://localhost:4791/#all'); await p.waitForTimeout(3000)
const bb = await p.locator('.row.map.orch').nth(1).boundingBox()
await p.mouse.move(bb.x + 300, bb.y + 18); await p.waitForTimeout(200)
await p.screenshot({ path: dir + 'after-7-session-hover.png', clip: { x: 0, y: 0, width: 550, height: 560 } })
await p.waitForTimeout(400)
console.log('card opens:', await p.locator('.card-float').count() === 1, '| lit rows:', await p.locator('.row.map.hov').count())
await b.close()
