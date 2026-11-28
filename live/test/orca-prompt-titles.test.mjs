import assert from 'node:assert/strict'
import { test } from 'node:test'
import { promptTitle } from '../lib/orca-prompt-titles.mjs'

const files = {
  '/tmp/s13/BRIEF.md': '# Build Stage 1 / Stage 3 flow rows in Paper: common brief for each Codex worker\n\nCaleb is a designer.\n',
  '/tmp/james/SOL-BRIEF.md': 'You are a Codex worker. Read COMMON.md first.\n\n## Job: unification pass, PROPOSALS ONLY\nGo through every frame.\n',
  '/tmp/fix.md': 'Task: fix the tooltip overlap on the header\n',
}
const read = path => { if (!(path in files)) throw new Error('gone'); return files[path] }

test('a "Read and follow <file>" worker is titled from the file\'s job and its own part of the dispatch', () => {
  assert.equal(promptTitle('d1', 'Read and follow /tmp/s13/BRIEF.md exactly.\n\nYOUR ROW: STAGE 3 · REVIEWER: review queue card → claimed', read), 'Build: Stage 3 · reviewer')
  assert.equal(promptTitle('d2', 'Read and follow /tmp/fix.md', read), 'Fix: the tooltip overlap on')
  // No action word anywhere: the job's first words and the worker's part, so no role badge.
  assert.equal(promptTitle('d3', 'Read and follow /tmp/james/SOL-BRIEF.md exactly.\n\nYOUR PAGES (Titanfall main): p-F-3 "(James) grading artifacts tab", p-E-1 "(James) rollouts"', read), 'Unification pass: grading artifacts tab')
})

test('not a pointer -> null; a title made from the file is kept after the file is gone', () => {
  assert.equal(promptTitle('d4', 'Check the overview', read), null)
  delete files['/tmp/s13/BRIEF.md']
  assert.equal(promptTitle('d1', 'Read and follow /tmp/s13/BRIEF.md exactly.\n\nYOUR ROW: STAGE 3 · REVIEWER: x', read), 'Build: Stage 3 · reviewer')
  // Never read, and gone: the worker's own part alone, with the verb of its dispatch text if any.
  assert.equal(promptTitle('d5', 'Read and follow /tmp/missing.md\n\nYOUR ROW: STAGE 1 · VISITOR: x', read), 'Stage 1 · visitor')
})
