// Orca sometimes stores a generated task title in place of the requested display name.
// Recover the original argument only when the same Bash call's receipt identifies the dispatch.
import { statSync } from 'node:fs'
import { yieldToEventLoop } from './time.mjs'
import { contentText, linesOf, mainTranscript } from './transcripts.mjs'

const START = /^[ \t]*(?:cd [^\n;&|]+ &&[ \t]*)?(?:for (\w+) in ([\w. -]+);[ \t\n]*do[ \t\n]+)?(?:orca(?:-dev|-ide)?|["']?\/[^\n"']+\/orca["']?)[ \t]+orchestration[ \t]+worker-start(?=[ \t]|$)(.*)$/gm
const WORD = /(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s"'\\;&|<>])+/y
const ID = /^ctx_[\w-]+$/

function displayArg(args) {
  let offset = 0
  const found = []
  while (offset < args.length) {
    while (/\s/.test(args[offset] ?? '')) offset++
    WORD.lastIndex = offset
    const match = WORD.exec(args)
    if (!match) break // redirection, pipe, or another command
    const [word] = match
    offset = WORD.lastIndex
    if (word.startsWith('--display-name=')) found.push(word.slice('--display-name='.length))
    if (word === '--display-name') {
      while (/\s/.test(args[offset] ?? '')) offset++
      WORD.lastIndex = offset
      found.push(WORD.exec(args)?.[0])
      if (!WORD.lastIndex) return undefined
      offset = WORD.lastIndex
    }
  }
  return found.length === 1 ? found[0] : undefined
}

function expandName(arg, variable, value) {
  if (/^'[^']*'$/.test(arg)) return arg.slice(1, -1).trim()
  const quoted = /^"((?:\\.|[^"\\])*)"$/.exec(arg)
  if (!quoted && /["']/.test(arg)) return undefined
  let unresolved = false
  const name = (quoted?.[1] ?? arg).replace(/\\(.)|\$\{(\w+)\}|\$(\w+)|[$`]/g, (text, escaped, braced, bare) => {
    if (escaped) return !quoted || /[$`"\\]/.test(escaped) ? escaped : text
    if (variable && (braced ?? bare) === variable) return value
    unresolved = true
    return text
  })
  return unresolved ? undefined : name.trim()
}

function launchFrom(command) {
  if (typeof command !== 'string' || !command.includes('--display-name')) return null
  const starts = [...command.matchAll(START)]
  // Multiple starts in one Bash call can produce receipts in any order.
  if (starts.length !== 1 || (command.match(/\borchestration\s+worker-start\b/g) ?? []).length !== 1) return null
  const [, variable, words, args] = starts[0]
  const arg = displayArg(args)
  if (!arg || arg.startsWith('--')) return null
  return { arg, variable, values: words?.trim().split(/\s+/) }
}

function receiptNames(launch, content) {
  const output = contentText(content, '\n').trim()
  if (launch.variable) {
    // A batch can print its loop value alongside each successful receipt. Pair by that value, never by line order.
    return output.split('\n').flatMap(line => {
      const match = /^([\w.-]+) True (ctx_[\w-]+) None$/.exec(line.trim())
      if (!match || !launch.values.includes(match[1])) return []
      return [[match[2], expandName(launch.arg, launch.variable, match[1])]]
    })
  }
  let id
  try {
    const receipt = JSON.parse(output)
    if (receipt?.ok === true) id = receipt.result?.dispatchId
  } catch {
    const lines = output.split('\n').filter(line => line.startsWith('dispatchId='))
    if (lines.length === 1) id = /^dispatchId=(ctx_[\w-]+) taskId=task_[\w-]+(?:\s|$)/.exec(lines[0])?.[1]
  }
  return typeof id === 'string' && ID.test(id) ? [[id, expandName(launch.arg)]] : []
}

const transcripts = new Map()
function noteLine(index, sessionId, line) {
  if (!line.includes('--display-name') && !line.includes('ctx_')) return
  let row
  try { row = JSON.parse(line) } catch { return }
  if (row.sessionId !== sessionId || !Array.isArray(row.message?.content)) return
  for (const block of row.message.content) {
    if (row.type === 'assistant' && block.type === 'tool_use' && block.name === 'Bash') {
      const launch = launchFrom(block.input?.command)
      if (launch) index.launches.set(block.id, launch)
    }
    if (row.type !== 'user' || block.type !== 'tool_result' || block.is_error) continue
    const launch = index.launches.get(block.tool_use_id)
    if (!launch) continue
    for (const [id, name] of receiptNames(launch, block.content)) {
      if (!name) continue
      const prior = index.names.get(id)
      index.names.set(id, prior === undefined || prior === name ? name : null)
    }
  }
}

export async function requestedOrcaNames(sessionId) {
  const path = mainTranscript(sessionId)
  if (!path) return null
  try {
    const stat = statSync(path)
    let index = transcripts.get(sessionId)
    if (!index || index.path !== path || index.ino !== stat.ino || index.offset > stat.size) {
      index = { path, ino: stat.ino, offset: 0, launches: new Map(), names: new Map() }
      transcripts.set(sessionId, index)
    }
    if (index.offset < stat.size) {
      const read = {}
      let yieldAt = Date.now() + 10
      for (const line of linesOf(path, index.offset, read)) {
        noteLine(index, sessionId, line)
        if (Date.now() >= yieldAt) {
          await yieldToEventLoop()
          yieldAt = Date.now() + 10
        }
      }
      index.offset = read.end ?? index.offset
    }
    return index.names
  } catch { return null }
}
