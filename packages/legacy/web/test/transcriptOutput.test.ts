// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import UiTabs from '~~/modules/ui/components/navigation/tabs/Tabs.vue'
import DiffView from '~/components/diff/View.vue'
import TranscriptToolOutput from '~/components/transcript/tool/Output.vue'
import TranscriptToolOutputToggle from '~/components/transcript/tool/OutputToggle.vue'
import Shell from '~/components/transcript/tool/Shell.vue'
import Row from '~/components/transcript/tool/Row.vue'
import { useToolCall } from '~/composables/transcript/useToolCall'
import { isIde } from '~~/modules/platform/ide'
import Description from '~/components/transcript/tool/Description.vue'
import Call from '~/components/transcript/tool/Call.vue'
import type { ToolItem } from '~/lib/session/types'
import { patchOf, toolIcon, toolTarget, ranOutsideSandbox } from '~/utils/tools'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import { highlightOutput, stripTerminalCodes } from '~/utils/highlight'
import { tt } from '~~/modules/locales/runtime'
import UiIconButton from '~~/modules/ui/components/element/icon-button/IconButton.vue'

vi.mock('~~/modules/platform/ide', () => ({ isIde: vi.fn(() => false) }))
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

it('keeps tool output free of a trailing cursor during and after streaming', async () => {
  const output = mount(TranscriptToolOutput, { props: { lines: highlightOutput('first\nsecond'), running: true } })
  expect(output.element.textContent).toBe('first\nsecond')
  expect(output.find('.h-caret').exists()).toBe(false)
  await output.setProps({ running: false })
  expect(output.find('.h-caret').exists()).toBe(false)
  expect(output.element.textContent).toBe('first\nsecond')
})

it('keeps Bash disclosure, background and stop as separate focusable buttons', async () => {
  const interrupt = vi.fn()
  const backgroundTool = vi.fn()
  const meta = reactive({ remote: false })
  for (const [key, value] of Object.entries({
    reactive, ranOutsideSandbox,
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
    global: { mocks: { tt, toolIcon }, components: { UiButton, TranscriptToolOutput }, stubs: { UiIcon: true, TranscriptToolAgent: true, DiffView: true, TranscriptToolOutputToggle: true } }
  })
  expect(call.get('pre').element.textContent).toBe('$ example\nfirst line')
  expect(call.find('.h-caret').exists()).toBe(false)
  expect(call.get('.h-shimmer').text()).toBe('Bash')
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
  expect(call.find('.h-shimmer').exists()).toBe(false)
  expect(disclosure.attributes('aria-expanded')).toBe('false')
  expect(call.findAll('button')).toHaveLength(1)
  await disclosure.trigger('click')
  expect(call.get('pre').text()).toContain('first line')
})

it('uses the shared patch view for transcript edits without review controls', async () => {
  for (const [key, value] of Object.entries({
    reactive, watch, patchOf, toolTarget,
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
      mocks: { tt, toolTarget, patchOf }, components: { DiffView, UiTabs },
      stubs: { UiButton: true, UiIcon: true, DiffDraft: true, DiffThread: true, TranscriptToolAgent: true, TranscriptToolOutput: true, TranscriptToolOutputToggle: true }
    }
  })
  const view = call.getComponent(DiffView)
  expect(view.props('capped')).toBe(true)
  expect(view.text()).toContain('example.ts')
  expect(view.find('[aria-label^="Comment on line"]').exists()).toBe(false)
  const split = view.findAll('[aria-label="Diff view"] [role="tab"]')[1]!
  expect(split.text()).toBe('Split')
  await split.trigger('click')
  expect(split.attributes('aria-selected')).toBe('true')
  expect(view.get('.grid-cols-2').text()).toContain('after')
})

function createTool(name: string, input: ToolItem['input'] = {}): ToolItem {
  return {
    kind: 'tool', id: 'task', name, input, status: 'ok', summary: '', output: '', result: null,
    resultSummary: '', durationMs: 5, startedAt: 0, messageId: 'message', grouped: true
  }
}

it('keeps the group disclosure independent of background submission and unlocks after failure', async () => {
  const pending = Promise.withResolvers<undefined>()
  const backgroundTool = vi.fn().mockReturnValueOnce(pending.promise)
  const add = vi.fn()
  vi.stubGlobal('useTasksStore', () => ({ backgroundTool }))
  vi.stubGlobal('useSessionStore', () => ({ sessions: { session: { meta: { remote: false } } } }))
  vi.stubGlobal('useToast', () => ({ add }))
  const row = mount(Row, {
    props: { tool: { ...createTool('Bash', { command: 'example' }), status: 'running' }, sessionId: 'session' },
    global: { mocks: { tt, toolIcon }, components: { UiButton }, stubs: { UiIcon: true, TranscriptToolCall: true } }
  })
  expect(row.find('button button').exists()).toBe(false)
  const action = row.get('button[title]')
  await Promise.all([action.trigger('click'), action.trigger('click')])
  expect(backgroundTool).toHaveBeenCalledExactlyOnceWith('session', 'task')
  expect(row.get('button[aria-expanded]').attributes('aria-expanded')).toBe('false')
  pending.reject(new Error('[unavailable] Retry'))
  await flushPromises()
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ description: 'Retry' }))
  await action.trigger('click')
  expect(backgroundTool).toHaveBeenCalledTimes(2)
})

it('routes successful calls to the host and only renders grouped targets with content', () => {
  vi.stubGlobal('useTasksStore', () => ({}))
  vi.stubGlobal('useSessionStore', () => ({ sessions: { session: { meta: { cwd: '/work' } } } }))
  vi.stubGlobal('useToast', vi.fn())
  vi.stubGlobal('useShow', () => ({}))
  const props = reactive({ tool: createTool('Read', { file_path: 'a.ts', offset: 2 }), sessionId: 'session', headless: true })
  expect(useToolCall(props).showTarget.value).toBeNull()
  vi.mocked(isIde).mockReturnValueOnce(true)
  const view = useToolCall(props)
  expect(view.editor.value).toBe(true)
  expect(view.showTarget.value).toEqual({ kind: 'file', path: 'a.ts', lineStart: 2, lineEnd: 0 })
  expect(view.hasBody.value).toBe(false)
  props.tool = createTool('Show', { target: 'file', path: 'b.ts' })
  expect(view.showTarget.value?.kind).toBe('file')
  expect(view.showTarget.value).toMatchObject({ path: '/work/b.ts' })
  expect(view.body.value).toBe('show')
  props.headless = false
  expect(view.hasBody.value).toBe(false)
  props.tool = { ...createTool('TerminalOpen'), result: { tab_id: 'tab' } }
  expect(view.showTarget.value).toEqual({ kind: 'terminal', terminalId: 'tab' })
  expect(view.editor.value).toBe(false)
  props.tool = createTool('Show', { target: 'url', url: 'https://example.org' })
  expect(view.editor.value).toBe(false)
  props.tool = createTool('Show', { target: 'diff' })
  expect(view.editor.value).toBe(false)
  props.tool = createTool('Show', { target: 'diff', path: 'a.ts' })
  expect(view.editor.value).toBe(true)
  props.tool.status = 'error'
  props.tool.output = '<tool_use_error>failed</tool_use_error>'
  expect(view.showTarget.value).toBeNull()
  expect(view.body.value).toBe('error')
  expect(view.errorText.value).toBe('failed')
})

function mountBody(tool: ToolItem) {
  for (const [key, value] of Object.entries({
    reactive, useTasksStore: () => ({}), useToast: vi.fn(), useShow: () => ({}),
    useSessionLinks: vi.fn(), useImageViewer: () => ({})
  })) vi.stubGlobal(key, value)
  return mount(Call, {
    props: { tool, sessionId: 'session', headless: true },
    global: {
      mocks: { tt }, components: { TranscriptToolOutput },
      stubs: { UiButton: true, UiIcon: true, TranscriptToolAgent: true, DiffView: true, TranscriptToolOutputToggle: true }
    }
  })
}

it('keeps multiline Bash output, diagnostic notes and the background message in their original order', async () => {
  const tool = createTool('Bash', { command: 'first\nsecond' })
  const call = mountBody({
    ...tool, status: 'error', output: 'workspace note\nsandbox details',
    result: { stdout: '\x1b[32mgreen\x1b[0m', stderr: 'failure', cwdNote: 'workspace note', sandboxNote: 'sandbox details', sandboxDenied: 'denied' }
  })
  expect(call.get('pre').element.textContent).toBe('$ first\nsecond\ngreen\nfailure\nworkspace note\ndenied')
  await call.setProps({ tool: { ...tool, output: 'Started job abc.', background: { taskId: 'abc', reason: 'agent' } } })
  expect(call.get('pre').element.textContent).toBe('$ first\nsecond\nStarted job abc.')
  expect(call.find('.h-caret').exists()).toBe(false)
})

it('renders literal Grep highlights and switches cleanly to filenames or an empty result', async () => {
  const tool = createTool('Grep', { pattern: 'a.b' })
  const call = mountBody({ ...tool, output: 'file.ts:2:a.ba.b axb\nfile.ts:3:xa.b\nother:1:axb' })
  expect(call.findAll('.bg-accent').map(node => node.text())).toEqual(['a.b', 'a.b', 'a.b'])
  expect(call.text()).toContain('a.ba.b axb')
  await call.setProps({ tool: { ...tool, output: 'only.ts' } })
  expect(call.text()).toBe('only.ts')
  await call.setProps({ tool: { ...tool, output: 'No matches found' } })
  expect(call.text()).toBe('Nothing found')
})

it('renders local host initials without contacting search results', () => {
  const results = ['one.test/a', 'one.test/b', 'two.test'].map(url => ({ title: url, url: 'https://' + url }))
  const call = mountBody({ ...createTool('WebSearch'), result: { results } })
  expect(call.find('img').exists()).toBe(false)
  expect(call.findAll('a').map(link => link.attributes('href'))).toEqual(results.map(result => result.url))
  expect(call.findAll('a')[2]?.text()).toContain('T')
  expect(call.findAll('a')[0]?.text()).toContain('O')
})

it('replaces a tool description only when its text changes and stops shimmering on completion', async () => {
  const page = mount(Description, { props: { text: 'Check files', running: true } })
  const initial = page.get('.h-shimmer').element
  await page.setProps({ text: 'Read config' })
  const next = page.get('.h-shimmer')
  expect(next.element).not.toBe(initial)
  expect(next.text()).toBe('Read config')
  await page.setProps({ running: false })
  expect(page.find('.h-shimmer').exists()).toBe(false)
  expect(page.get('.block').element).toBe(next.element)
  page.unmount()
})

it('overlaps tool labels during a change and exposes only the latest description', async () => {
  const page = mount(Description, {
    props: { text: 'Check files', running: true },
    global: { stubs: { transition: false } }
  })
  await page.setProps({ text: 'Read config' })
  expect(page.get('.h-description-leave-active').text()).toBe('Check files')
  expect(page.get('.h-description-enter-active').text()).toBe('Read config')
  await page.setProps({ text: 'Run tests' })
  const current = page.findAll('.h-description:not([aria-hidden])')
  expect(current).toHaveLength(1)
  expect(current[0]!.text()).toBe('Run tests')
  expect(current[0]!.classes()).toContain('h-shimmer')
})
