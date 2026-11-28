import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'deck-orch-'))
process.env.HOME = home
const { parseBoard, parseRoutes, orchestrationAt, orchestrationRoot, sessionOrchestration } = await import('../lib/orchestration.mjs')

// The two board styles seen so far: "N. rule · Source: …" list items, and "**#N** rule" with detail lines.
const listBoard = `# Rules board

**Order of truth:** Caleb's words → the code. This project has no design file.

1. Light mode switch in Settings. · Scope: whole page. · Source: CALEB, "light mode" (2026-11-24).
2. ~~Folders on by default.~~ Replaced by #3. · Source: CALEB (2026-11-24).
3. Folders off by default. · Scope: list. · Source: PROPOSED.

## Open questions
- (none yet)
`
const hashBoard = `# Titanfall rules board

## The ladder (order of truth)

**Caleb's words → Paper → the app.**

1. **Caleb's words:** the CALEB entries below.
2. **Paper:** the design file.

## How to use this board
- Cite the entry number (#N).

## Global wording

**#1** Say "Star", never "Upvote".
- Scope: all UI copy.
- Where: both · Source: CALEB "keep the star" (2026-11-25) · Replaces: —

**#2** ~~Say "seats".~~ Replaced by #3.
- Where: both · Source: CALEB "seats" (2026-11-24)

**#3** Say "contributors".
- Where: both · Source: PROPOSED · Replaces: #2

## Rejected inventions (never reintroduce)
- **A "Back to grading" footer.** Caleb: "never" (2026-11-27).

## Open questions for Caleb

1. **#3** Contributors everywhere?
2. Show the tag on every card?
`

test('list-style board: order, entries, CALEB/PROPOSED/struck counts, no open questions', () => {
  const b = parseBoard(listBoard)
  assert.equal(b.order, "Caleb's words → the code")
  assert.deepEqual(b.entries.map(e => [e.n, e.source, e.struck]), [[1, 'caleb', false], [2, 'caleb', true], [3, 'proposed', false]])
  assert.equal(b.entries[0].text, 'Light mode switch in Settings.')
  assert.deepEqual(b.counts, { caleb: 1, proposed: 1, struck: 1 })
  assert.deepEqual(b.questions, [])
})

test('"#N" board: the ladder and rejected ideas are not entries; detail lines give the source; open questions listed', () => {
  const b = parseBoard(hashBoard)
  assert.equal(b.order, "Caleb's words → Paper → the app")
  assert.deepEqual(b.entries.map(e => [e.n, e.text, e.source, e.struck]), [
    [1, 'Say "Star", never "Upvote".', 'caleb', false],
    [2, 'Say "seats". Replaced by #3.', 'caleb', true],
    [3, 'Say "contributors".', 'proposed', false],
  ])
  assert.deepEqual(b.counts, { caleb: 1, proposed: 1, struck: 1 })
  assert.deepEqual(b.questions, ['#3 Contributors everywhere?', 'Show the tag on every card?'])
})

test('routes: columns found by name, "—" helper is empty, other tables and prose ignored', () => {
  const md = `# Routes

| Thing | Value |
|---|---|
| a | b |

| Area | Owns | Does NOT own | Source of truth | Current helper | Status |
|---|---|---|---|---|---|
| Page UI | **web/** | hooks/ | RULES-BOARD | a86950ffd01bd38d3 | active |
| QA | checks | any edits | QA-CHECKLIST.md | — | idle |
`
  assert.deepEqual(parseRoutes(md), [
    { area: 'Page UI', owns: 'web/', notOwns: 'hooks/', source: 'RULES-BOARD', helper: 'a86950ffd01bd38d3', status: 'active' },
    { area: 'QA', owns: 'checks', notOwns: 'any edits', source: 'QA-CHECKLIST.md', helper: '', status: 'idle' },
  ])
  assert.deepEqual(parseRoutes('no table here'), [])
})

test('files: found in the working folder or the AGENTS.md folder above it; neither file -> null; re-read on change', () => {
  const proj = join(home, 'proj'), sub = join(proj, 'app', 'src')
  mkdirSync(sub, { recursive: true })
  writeFileSync(join(proj, 'AGENTS.md'), '# agents')
  assert.equal(orchestrationRoot(sub), null) // AGENTS.md but neither file
  assert.equal(orchestrationAt(proj), null)
  writeFileSync(join(proj, 'AGENT-ROUTES.md'), '| Area | Current helper | Status |\n|---|---|---|\n| QA | — | idle |\n')
  assert.equal(orchestrationRoot(sub), proj)
  const o = orchestrationAt(proj)
  assert.equal(o.board, null)
  assert.equal(o.routes[0].area, 'QA')
  writeFileSync(join(proj, 'AGENT-ROUTES.md'), '| Area | Current helper | Status |\n|---|---|---|\n| QA | abc | active |\n')
  utimesSync(join(proj, 'AGENT-ROUTES.md'), new Date(), new Date(Date.now() + 5000))
  assert.equal(orchestrationAt(proj).routes[0].helper, 'abc')
  writeFileSync(join(proj, 'RULES-BOARD.md'), listBoard)
  assert.equal(orchestrationAt(proj).board.entries.length, 3)
  assert.equal(orchestrationAt(proj, { board: false }).board, null) // routes only
  assert.equal(orchestrationAt(proj, { board: false }).routes[0].helper, 'abc')
})

test('a session is found through its transcript\'s last working folder', () => {
  const sid = '11111111-2222-3333-4444-555555555555'
  const dir = join(home, '.claude', 'projects', '-x')
  mkdirSync(dir, { recursive: true })
  const proj = join(home, 'proj')
  writeFileSync(join(dir, `${sid}.jsonl`), [JSON.stringify({ cwd: home, type: 'user' }), JSON.stringify({ cwd: join(proj, 'app'), type: 'user' })].join('\n') + '\n')
  assert.equal(sessionOrchestration(sid).root, proj)
  assert.equal(sessionOrchestration('99999999-2222-3333-4444-555555555555'), null)
})

