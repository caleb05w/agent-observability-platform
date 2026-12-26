import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'deck-icon-'))
process.env.HOME = home
const { findIcon, insideImage, projectRoot, sessionIcon } = await import('../lib/project-icon.mjs')
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

test('finds the icon in public/, from a working folder below the repo root', () => {
  const root = join(home, 'app'), sub = join(root, 'src', 'deep')
  mkdirSync(join(root, '.git'), { recursive: true }); mkdirSync(join(root, 'public')); mkdirSync(sub, { recursive: true })
  writeFileSync(join(root, 'public', 'favicon.png'), PNG)
  assert.equal(projectRoot(sub), root)
  assert.match(findIcon(projectRoot(sub)), /public[/\\]favicon\.png$/)
})

test('follows <link rel="icon"> in index.html', () => {
  const root = join(home, 'linked')
  mkdirSync(join(root, 'img'), { recursive: true }); writeFileSync(join(root, 'AGENTS.md'), '')
  writeFileSync(join(root, 'img', 'brand.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  writeFileSync(join(root, 'index.html'), '<link rel="icon" type="image/svg+xml" href="img/brand.svg?v=2">')
  assert.match(findIcon(root), /img[/\\]brand\.svg$/)
})

test('no icon: null', () => {
  const root = join(home, 'plain'); mkdirSync(join(root, '.git'), { recursive: true })
  writeFileSync(join(root, 'README.md'), 'hi')
  assert.equal(findIcon(root), null)
})

test('refuses a path outside the folder, through ../, a link, or a non-image', () => {
  const root = join(home, 'safe'), out = join(home, 'secret.png')
  mkdirSync(root, { recursive: true }); writeFileSync(out, PNG)
  assert.equal(insideImage(root, join(root, '..', 'secret.png')), null)
  symlinkSync(out, join(root, 'favicon.png'))
  assert.equal(insideImage(root, join(root, 'favicon.png')), null)
  assert.equal(findIcon(root), null)
  writeFileSync(join(root, 'index.html'), '<link rel="icon" href="../secret.png"><link rel="icon" href="/etc/passwd">')
  assert.equal(findIcon(root), null)
  writeFileSync(join(root, 'notes.txt'), 'x')
  assert.equal(insideImage(root, join(root, 'notes.txt')), null)
})

test('All sessions gets the agent-guide project icon', () => {
  const root = join(home, 'Documents', 'github', 'agent-guide')
  mkdirSync(join(root, 'src', 'app'), { recursive: true })
  writeFileSync(join(root, 'src', 'app', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  assert.equal(sessionIcon('all')?.type, 'image/svg+xml')
})
