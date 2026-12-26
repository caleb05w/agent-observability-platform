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
// Project icons come from the real server. The fixture's two made-up sessions borrow real sessions' projects
// (Alara's Next.js app, agent-guide) so the shot shows found icons; the real session (a scratch folder) has none.
const BORROW = { '2b7e0c1a-5d3f-4e8a-9c21-7f6a1b2c3d4e': 'dc2e7893-b7f5-4139-bbf9-b9d4e29bc59b', '3c8f1d2b-6e4a-4f9b-8d32-8a7b2c3d4e5f': '3440e3ae-5a2e-410d-b70d-3a013efb5278' }
await p.route('**/api/**', async r => { const u = r.request().url()
  if (u.includes('/api/project-icon')) { const id = new URL(u).searchParams.get('id'); const res = await fetch('http://localhost:4791/api/project-icon?id=' + (BORROW[id] ?? id)); return r.fulfill({ status: res.status, contentType: res.headers.get('content-type') ?? 'text/plain', body: Buffer.from(await res.arrayBuffer()) }) }
  if (r.request().method() !== 'GET' || u.includes('/api/build')) return r.fulfill({ status: 200, body: '{}' }); const f = fx + key(u); return r.fulfill({ status: 200, contentType: 'application/json', body: fs.existsSync(f) ? fs.readFileSync(f) : 'null' }) })
await p.goto('http://localhost:4791/#all'); await p.waitForTimeout(3000)
await p.click('.switch'); await p.waitForTimeout(600)
await p.screenshot({ path: dir + 'after-11-project-icons.png', clip: { x: 0, y: 0, width: 550, height: 280 } })
console.log('icons in menu:', await p.locator('.menu .pjic').count(), '| dots:', await p.locator('.menu .dot').count())
await b.close()
