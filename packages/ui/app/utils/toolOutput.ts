import type { ToolItem } from '~/lib/session/types'
import { stripTerminalCodes } from './highlight'
import { bashCwdNote, bashSandboxDenied, withoutCwdNote } from './tools'

const BACKGROUND_REASONS = {
  user: 'Moved to the background by you',
  queued_message: 'Moved to the background so your message could be delivered',
  agent: 'Started in the background by the agent',
  auto: 'Moved to the background after its timeout'
}

function resolveBackgroundNote(tool: ToolItem) {
  if (!tool.background) return ''
  const { taskId, reason } = tool.background
  const sent = tool.output.trim()
  if (sent.includes(taskId)) return sent
  return `${BACKGROUND_REASONS[reason]}. Background task ${taskId}.`
}

/**
 * Separate command output from the notes already included in the model's result.
 * @param tool A Bash call with streamed text or its final structured result.
 * @returns Nonempty blocks in display order, following the command.
 */
export function resolveBashOutput(tool: ToolItem) {
  const failed = tool.status === 'error'
  const { stdout, stderr } = tool.result ?? {}
  const raw = failed ? [stdout, stderr, tool.output].filter(Boolean).join('\n') : String(stdout ?? tool.output)
  const text = stripTerminalCodes(raw).replace(/\n$/, '')
  const cwd = bashCwdNote(tool)
  const sandbox = bashSandboxDenied(tool)
  const background = resolveBackgroundNote(tool)
  const output = withoutCwdNote(withoutCwdNote(text, sandbox.note), cwd)
  return [
    { text: output.trim() === background ? '' : output, tone: failed ? 'text-bad/80' : 'text-muted' },
    { text: background, tone: 'text-dimmed italic' },
    { text: cwd, tone: 'text-dimmed' },
    { text: sandbox.summary, tone: 'text-warn' }
  ].filter(block => block.text.trim())
}

/**
 * Group consecutive Grep matches while retaining the plain file list for other output modes.
 * @param tool Grep request with its literal highlight pattern and returned content.
 * @returns Line groups with highlighted fragments or a fallback list of nonempty lines.
 */
export function resolveGrepOutput(tool: ToolItem) {
  const pattern = String(tool.input.pattern ?? '')
  const lines = String(tool.result?.content ?? tool.output).split('\n')
  const groups: { file: string, lines: { number: string, parts: string[] }[] }[] = []
  for (const line of lines) {
    const match = line.match(/^(.+?):(\d+):(.*)$/)
    if (!match) continue
    const file = match[1]!
    const text = match[3]!
    let group = groups.at(-1)
    if (group?.file !== file) {
      group = { file, lines: [] }
      groups.push(group)
    }
    group.lines.push({ number: match[2]!, parts: pattern ? text.split(pattern) : [text] })
  }
  const plain = groups.length ? [] : lines.map(line => line.trim()).filter(line => line && !/^no (matches|files) found/i.test(line))
  return { pattern, groups, plain }
}
