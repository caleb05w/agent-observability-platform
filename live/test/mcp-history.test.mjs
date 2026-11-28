import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// A fake home with one session transcript and one subagent transcript; the modules read them when first imported.
const home = mkdtempSync(join(tmpdir(), 'deck-mcp-'))
process.env.HOME = home
process.env.SUBAGENT_DECK_LIVE = join(home, 'live')
mkdirSync(join(home, 'live', 'sessions'), { recursive: true })
const dir = join(home, '.claude', 'projects', '-Users-me-app')
const sid = '11111111-2222-3333-4444-555555555555'
mkdirSync(join(dir, sid, 'subagents'), { recursive: true })
const use = (name, at) => JSON.stringify({ type: 'assistant', timestamp: new Date(at).toISOString(), message: { content: [{ type: 'tool_use', name, input: {} }] } })
writeFileSync(join(dir, `${sid}.jsonl`), [
  use('mcp__paper__write_html', 1000),
  use('mcp__paper__get_screenshot', 2000),
  use('mcp__paper__write_html', 3000),
  use('mcp__claude_ai_Mobbin__search_screens', 4000),
  use('Bash', 5000),
].join('\n') + '\n')
writeFileSync(join(dir, sid, 'subagents', 'agent-a1.jsonl'), [
  use('mcp__paper__write_html', 6000),
  use('mcp__paper__get_basic_info', 7000),
].join('\n') + '\n')

const { sessionMcp } = await import('../lib/history.mjs')

test('sessionMcp counts each tool, without the mcp__<server>__ prefix, and they add up to the server total', () => {
  const rows = sessionMcp(sid)
  const paper = rows.find(x => x.server === 'Paper')
  assert.equal(paper.calls, 5)
  assert.deepEqual(paper.tools, [{ name: 'write_html', n: 3 }, { name: 'get_screenshot', n: 1 }, { name: 'get_basic_info', n: 1 }])
  assert.deepEqual(paper.agents.sort(), ['a1', 'main'])
  const mobbin = rows.find(x => x.server === 'Mobbin')
  assert.deepEqual(mobbin.tools, [{ name: 'search_screens', n: 1 }])
  for (const x of rows) assert.equal(x.tools.reduce((a, t) => a + t.n, 0), x.calls)
})
