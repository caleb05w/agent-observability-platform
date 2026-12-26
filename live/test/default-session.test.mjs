// The page opened without a session in its link (#id) picks the chat that last did work, not the newest file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultSession } from '../../web/src/lib/defaultSession.ts'

test('picks the chat that last did work, not the file written last', () => {
  // Every open session rewrites its file every 2 s, so updatedAt says nothing about which chat you use.
  const list = [
    { id: 'all', updatedAt: 0 },
    { id: 'other-chat', updatedAt: 2000, day: { last: 100 } },
    { id: 'this-chat', updatedAt: 1000, day: { last: 900 } },
  ]
  assert.equal(defaultSession(list)?.id, 'this-chat')
  // The next poll, the other file is written last: the pick stays the same.
  list[2].updatedAt = 3000
  list[1].updatedAt = 4000
  assert.equal(defaultSession(list)?.id, 'this-chat')
})

test('never picks All sessions or a T3 helper session', () => {
  const list = [
    { id: 'all', updatedAt: 9 },
    { id: 'helper', parentId: 'parent', updatedAt: 8, day: { last: 999 } },
    { id: 'parent', updatedAt: 1, day: { last: 10 } },
  ]
  assert.equal(defaultSession(list)?.id, 'parent')
})

test('chats with no use today fall back to the newest file', () => {
  assert.equal(defaultSession([{ id: 'a', updatedAt: 1 }, { id: 'b', updatedAt: 2 }])?.id, 'b')
  assert.equal(defaultSession([{ id: 'all', updatedAt: 0 }]), undefined)
})
