// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import TranscriptToolOutput from '~/components/transcript/tool/Output.vue'
import TranscriptToolOutputToggle from '~/components/transcript/tool/OutputToggle.vue'
import Shell from '~/components/transcript/tool/Shell.vue'
import { highlightOutput, stripTerminalCodes } from '~/utils/highlight'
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
