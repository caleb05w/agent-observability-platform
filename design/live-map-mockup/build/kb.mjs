// Keyboard + dark mode check: Tab to a row, Enter pins its card, Escape closes it and focus returns; one dark still.
import { createRequire } from 'module'
import fs from 'fs'
const require = createRequire('/Users/caleb/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/')
const { chromium } = require('playwright-core')
const dir = new URL('.', import.meta.url).pathname, fx = dir + 'fixture-rich/'
const key = u => { const x = new URL(u); return (x.pathname + x.search).replace(/[^a-z0-9]+/gi, '_').slice(0, 180) + '.json' }
const NOW = Number(fs.readFileSync(fx + 'now.txt', 'utf8'))
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
for (const scheme of ['light', 'dark']) {
  const p = await b.newPage({ viewport: { width: 550, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme })
  p.on('pageerror', e => console.log('ERR', e.message))
  await p.addInitScript(`{ const dn = Date.now.bind(Date); const off = ${NOW} - dn(); Date.now = () => dn() + off; }`)
  await p.routeWebSocket(/api\/ws/, () => {})
  await p.route('**/api/**', r => { const u = r.request().url(); if (r.request().method() !== 'GET' || u.includes('/api/build')) return r.fulfill({ status: 200, body: '{}' }); const f = fx + key(u); return r.fulfill({ status: 200, contentType: 'application/json', body: fs.existsSync(f) ? fs.readFileSync(f) : 'null' }) })
  await p.goto('http://localhost:4791/#all'); await p.waitForTimeout(3000)
  if (scheme === 'light') {
    await p.locator('.row.map.sub').nth(1).focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(500)
    const pinned = await p.locator('.pin-slot .card').count()
    await p.keyboard.press('Escape'); await p.waitForTimeout(500)
    console.log('Enter pins:', pinned === 1, '| Esc closes:', await p.locator('.pin-slot .card').count() === 0, '| focus back on row:', await p.evaluate(() => document.activeElement?.matches('.row.map.sub')))
  } else {
    const r = p.locator('.row.map.sub.working').nth(1); const bb = await r.boundingBox()
    await p.mouse.move(bb.x + 250, bb.y + 18); await p.waitForTimeout(800)
    await p.screenshot({ path: dir + 'after-rich-6-dark-hover.png', fullPage: true })
  }
  await p.close()
}
await b.close()
