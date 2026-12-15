// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DiffView from '~/components/diff/View.vue'
import TranscriptToolOutput from '~/components/transcript/tool/Output.vue'
import TranscriptToolOutputToggle from '~/components/transcript/tool/OutputToggle.vue'
import Shell from '~/components/transcript/tool/Shell.vue'
import Call from '~/components/transcript/tool/Call.vue'
import type { ToolItem } from '~/lib/session/types'
import { bashCwdNote, bashLabel, bashSandboxDenied, isEditTool, mcpParts, patchOf, toolTarget, ranOutsideSandbox, toolMeta, withoutCwdNote } from '~/utils/tools'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import { highlightCode, highlightOutput, stripTerminalCodes } from '~/utils/highlight'
import { tt } from '~~/modules/locales/runtime'
import UiIconButton from '~~/modules/ui/components/element/icon-button/IconButton.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  for (const [key, value] of Object.entries({
    tt, computed, ref, highlightOutput, stripTerminalCodes,
    useSessionStore: () => ({}), useNow: () => ref(0), formatSeconds: () => '1s'
  })) vi.stubGlobal(key, value)
})

it('folds shell output and restores stdout, stderr, notices and working folder in order', async () => {
  const shell = mount(Shell, {
    props: {
      sessionId: 'session',
      item: {
        kind: 'shell', id: 'task', command: 'example', cwd: '/workspace', state: 'error', exitCode: 1,
        durationMs: 1000, startedAt: 0, output: 'start\n\nend\n', stderr: 'warning\n', error: 'failed', truncated: true
      }
    },
    global: {
      mocks: { tt },
      components: { TranscriptToolOutput, TranscriptToolOutputToggle, UiIconButton },
      stubs: { UiButton: true, UiIcon: true, UTooltip: { template: '<slot />' } }
    }
  })
  const trigger = shell.get('button[aria-label="Collapse output"]')
  expect(trigger.attributes('aria-expanded')).toBe('true')
  await trigger.trigger('click')
  expect(shell.find('pre').exists()).toBe(false)
  expect(shell.text()).not.toContain('/workspace')
  expect(trigger.attributes('aria-expanded')).toBe('false')
  await shell.get('button[aria-label="Expand output"]').trigger('click')
  expect(shell.get('pre').element.textContent).toBe('start\n\nend\nwarning\nfailed\n[long output: the middle was cut]\n')
  expect(shell.text()).toContain('/workspace')
})

it('keeps the streaming cursor on the last tool line until completion', async () => {
  const output = mount(TranscriptToolOutput, { props: { lines: highlightOutput('first\nsecond'), running: true } })
  expect(output.element.textContent).toBe('first\nsecond')
  expect(output.find('.h-caret').exists()).toBe(true)
  await output.setProps({ running: false })
  expect(output.find('.h-caret').exists()).toBe(false)
  expect(output.element.textContent).toBe('first\nsecond')
})

it('keeps Bash disclosure, background and stop as separate focusable buttons', async () => {
  const interrupt = vi.fn()
  const backgroundTool = vi.fn()
  const meta = reactive({ remote: false })
  for (const [key, value] of Object.entries({
    reactive, highlightCode, bashCwdNote, bashLabel, bashSandboxDenied, isEditTool, mcpParts, ranOutsideSandbox, toolMeta, withoutCwdNote,
    useSessionStore: () => ({ sessions: { session: { meta } }, interrupt }),
    useTasksStore: () => ({ backgroundTool }),
    useToast: vi.fn(), useShow: () => ({}), useSessionLinks: vi.fn(), useImageViewer: () => ({})
  })) vi.stubGlobal(key, value)
  const tool: ToolItem = {
    kind: 'tool', id: 'task', name: 'Bash', input: { command: 'example' }, status: 'running',
    summary: '', output: 'first line', result: null, resultSummary: '', durationMs: 5, startedAt: 0, messageId: 'message', grouped: false
  }
  const call = mount(Call, {
    props: { tool, sessionId: 'session' },
    global: { mocks: { tt }, components: { UiButton }, stubs: { UiIcon: true, TranscriptToolAgent: true, DiffView: true, TranscriptToolOutput: true, TranscriptToolOutputToggle: true } }
  })
  expect(call.find('button button').exists()).toBe(false)
  const disclosure = call.get('button[aria-expanded]')
  await call.get('button[title]').trigger('click')
  await call.findAll('button').find(button => button.text() === 'Stop')!.trigger('click')
  expect(backgroundTool).toHaveBeenCalledOnce()
  expect(interrupt).toHaveBeenCalledOnce()
  expect(backgroundTool).toHaveBeenCalledWith('session', 'task')
  expect(interrupt).toHaveBeenCalledWith('session')
  expect(disclosure.attributes('aria-expanded')).toBe('true')
  meta.remote = true
  await call.vm.$nextTick()
  expect(call.text()).not.toContain('Run in background')
  expect(call.text()).toContain('Stop')
  await call.setProps({ tool: { ...tool, status: 'ok' } })
  expect(disclosure.attributes('aria-expanded')).toBe('false')
  expect(call.findAll('button')).toHaveLength(1)
  await disclosure.trigger('click')
  expect(call.get('pre').text()).toContain('first line')
})

it('uses the shared patch view for transcript edits without review controls', async () => {
  for (const [key, value] of Object.entries({
    reactive, watch, isEditTool, patchOf, toolTarget,
    useTasksStore: () => ({}), useToast: vi.fn(), useShow: () => ({}), useSessionLinks: vi.fn(), useImageViewer: () => ({})
  })) vi.stubGlobal(key, value)
  const tool: ToolItem = {
    kind: 'tool', id: 'edit', name: 'Edit', input: { file_path: 'example.ts' }, status: 'ok',
    summary: '', output: '', resultSummary: '', durationMs: 5, startedAt: 0, messageId: 'message', grouped: false,
    result: { structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-before', '+after'] }] }
  }
  const call = mount(Call, {
    props: { tool, sessionId: 'session' },
    global: {
      mocks: { tt, toolTarget, patchOf }, components: { DiffView },
      stubs: { UiButton: true, UiIcon: true, DiffDraft: true, TranscriptToolAgent: true, TranscriptToolOutput: true, TranscriptToolOutputToggle: true }
    }
  })
  const view = call.getComponent(DiffView)
  expect(view.props('capped')).toBe(true)
  expect(view.text()).toContain('example.ts')
  expect(view.find('[aria-label^="Comment on line"]').exists()).toBe(false)
  await view.get('[aria-label="Diff view"] button:last-child').trigger('click')
  expect(view.get('.grid-cols-2').text()).toContain('after')
})
