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
const row = p.locator('.row.map.sub.working').first()
await row.click(); await p.mouse.move(540, 990); await p.waitForTimeout(600)
const top = (await p.locator('.row.map.orch').first().boundingBox()).y
await p.screenshot({ path: dir + 'after-8-card.png', clip: { x: 0, y: top - 8, width: 550, height: 520 } })
console.log('close btn:', await p.locator('.card-close').count(), '| header:', await p.locator('.card-h').count(), '| facts shown:', await p.locator('.card .card-facts').count())
await p.locator('.card .card-more').click(); await p.waitForTimeout(500)
await p.screenshot({ path: dir + 'after-9-card-open.png', clip: { x: 0, y: top - 8, width: 550, height: 600 } })
console.log('facts after open:', await p.locator('.card .card-facts').count(), '| links:', await p.locator('.card .card-links').count())
await p.keyboard.press('Escape'); await p.waitForTimeout(400)
console.log('esc closes:', await p.locator('.pin-slot').count() === 0)
await row.click(); await p.waitForTimeout(400); await row.click(); await p.mouse.move(540, 990); await p.waitForTimeout(500)
console.log('second click closes:', await p.locator('.pin-slot').count() === 0)
await p.evaluate(() => {
  for (const r of [document.querySelector('#agents .row.map.sub.working'), document.querySelector('#agents .row.map.orch')]) {
    const b = document.createElement('span'); b.className = 'ball'; r.querySelector(':scope > .balls').append(b)
  }
})
await p.waitForTimeout(300)
const geo = await p.evaluate(() => {
  const r = document.querySelector('#agents .row.map.sub.working'), o = r.getBoundingClientRect()
  const c = e => { const b = e.getBoundingClientRect(); return [b.left + b.width / 2 - o.left, b.top + b.height / 2 - o.top].map(v => v.toFixed(1)).join(',') }
  const xs = sel => [...document.querySelectorAll('#agents .row.map')].map(x => Math.round(x.querySelector(sel).getBoundingClientRect().left))
  return { ball: c(r.querySelector('.ball')), node: c(r.querySelector('.gut .node')), cost: [...new Set(xs('.c-usd'))], ringRight: [...new Set([...document.querySelectorAll('#agents .row.map .mid .rx')].map(x => Math.round(x.getBoundingClientRect().right)))] }
})
console.log(JSON.stringify(geo))
await p.screenshot({ path: dir + 'after-10-active-dot.png', clip: { x: 0, y: top - 8, width: 550, height: 400 } })
await b.close()
