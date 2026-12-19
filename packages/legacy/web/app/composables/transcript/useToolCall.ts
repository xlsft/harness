import { computed, ref } from 'vue'
import type { ShowTarget, ToolItem } from '~/lib/session/types'
import { resolveBashOutput, resolveGrepOutput } from '~/utils/toolOutput'
import { highlightCode, highlightOutput } from '~/utils/highlight'
import { canOpenInEditor, showPaneTitle, showTargetOf, terminalTargetOf } from '~/utils/show'
import { mcpParts, toolTarget } from '~/utils/tools'
import { isIde } from '~~/modules/platform/ide'
import { useToolHeader } from './useToolHeader'

const TOOL_ROWS = new Set([
  'Read', 'Glob', 'LS', 'LSP', 'Wait', 'EnterWorktree', 'ExitWorktree', 'ChangeDirectory',
  'RequestDirectory', 'ProposeBranch', 'SyncWithBase', 'Monitor', 'SessionSend', 'SessionDismiss',
  'SessionArchive', 'PushNotification'
])

/**
 * Select the presentation and navigation target for an expanded transcript call.
 * @param props A standalone call or the body below an expanded group row.
 * @returns The header, disclosure state, visible output and pane action.
 */
export function useToolCall(props: { tool: ToolItem, sessionId: string, headless: boolean, verbose?: boolean }) {
  const header = useToolHeader(props)
  const { agent, edit, isBash } = header
  const store = useSessionStore()
  const { show } = useShow()
  const editor = isIde()
  const t = computed(() => props.tool)
  // Bash: open while the command runs, folded once it is done, unless the user toggled it.
  const toggled = ref<boolean | null>(null)
  const open = computed<boolean>({
    // Headless, the parent's row already did the opening.
    get: () => toggled.value ?? (props.verbose || props.headless || t.value.name !== 'Bash' || t.value.status === 'running'),
    set: (v: boolean) => (toggled.value = v)
  })
  const mcp = computed(() => mcpParts(t.value.name))
  const kind = computed(() => {
    if (agent.value) return 'agent'
    if (edit.value && t.value.status === 'ok') return 'diff'
    if (t.value.name === 'Grep') return 'grep'
    if (t.value.name === 'WebSearch' || t.value.name === 'WebFetch') return 'web'
    if (mcp.value) return 'mcp'
    if (t.value.name === 'Show') return 'show'
    if (TOOL_ROWS.has(t.value.name)) return 'row'
    return isBash.value ? 'bash' : 'output'
  })

  const output = computed(() => String(t.value.result?.stdout ?? t.value.output ?? ''))
  const outputLines = computed(() => highlightOutput(output.value))
  const commandLines = computed(() => highlightCode(String(t.value.input.command ?? ''), 'bash'))
  const bashOutput = computed(() => resolveBashOutput(t.value))
  const grep = computed(() => resolveGrepOutput(t.value))

  const webResults = computed(() => {
    const results = t.value.result?.results
    if (!Array.isArray(results)) return []
    return (results as { title: string, url: string }[]).map(({ title, url }) => ({
      title, url, host: url.replace(/^https?:\/\//, '').split('/')[0] ?? ''
    }))
  })

  const showTarget = computed<ShowTarget | null>(() => {
    const { status, name, input, result } = props.tool
    if (status !== 'ok') return null
    if (name.startsWith('Terminal')) return terminalTargetOf(result)
    if (editor && name === 'Read' && typeof input.file_path === 'string') {
      return { kind: 'file', path: input.file_path, lineStart: typeof input.offset === 'number' ? input.offset : 0, lineEnd: 0 }
    }
    if (name !== 'Show') return null
    return showTargetOf(input, result, store.sessions[props.sessionId]?.meta.cwd ?? '')
  })
  const showIn = computed<string>(() => showTarget.value ? showPaneTitle(showTarget.value.kind) : '')

  // Text of a failed call: the tool_result content (results of other kinds are JSON).
  // (Tool errors come wrapped in a <tool_use_error> tag for the model; the card shows the message alone.)
  const errorText = computed(() => String(t.value.output || t.value.result?.error || t.value.result?.message || '').replace(/<\/?tool_use_error>/g, '').trim())

  const webText = computed(() => String(t.value.result?.result ?? t.value.output ?? '').trim())

  // Headless under a labelled row: what the call really did (Bash shows its command, diffs their path).
  const concrete = computed(() => props.headless && !isBash.value && kind.value !== 'diff' && String(t.value.input.description ?? '').trim() ? toolTarget(t.value) : '')

  const body = computed(() => {
    if (!open.value) return
    if (t.value.status === 'error' && !isBash.value) return errorText.value ? 'error' : undefined
    switch (kind.value) {
      case 'output': return outputLines.value.some(line => line.length) ? 'output' : undefined
      case 'web': return webResults.value.length || webText.value ? 'web' : undefined
      case 'show': return props.headless && showTarget.value ? 'show' : undefined
      case 'row': return
      default: return kind.value
    }
  })
  const hasBody = computed<boolean>(() => !!(concrete.value || t.value.images?.length || body.value))

  return {
    ...header, kind, open, mcp, body, hasBody, concrete, errorText, output, outputLines,
    commandLines, bashOutput, grep, webResults, webText,
    editor: computed(() => editor && !!showTarget.value && canOpenInEditor(showTarget.value)),
    showIn, showTarget, show
  }
}
