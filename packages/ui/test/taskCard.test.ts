// @vitest-environment happy-dom
// XH-55: the background command row fits narrow screens: the label and the command truncate, Stop stays visible.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TranscriptTaskCard from '~/components/transcript/TaskCard.vue'
import { tt } from '~~/modules/locales/runtime'

let wrapper: VueWrapper | undefined

const task = {
  id: 't1',
  state: 'running',
  command: 'pnpm --filter ui dev --port 5173',
  description: '',
  tail: '',
  startedAt: Date.now() - 60_000,
  exitCode: 0,
  durationMs: 0
}

beforeEach(() => {
  for (const [name, fn] of Object.entries({ ref, computed, watch, onBeforeUnmount })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useNow', () => ref(Date.now()))
  vi.stubGlobal('useSessionStore', () => ({ stopTask: vi.fn() }))
  vi.stubGlobal('usePanes', () => ({ openPane: vi.fn() }))
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useRouter', () => ({ push: vi.fn() }))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('formatClock', () => '1m 00s')
  vi.stubGlobal('formatDuration', () => '1m 00s')
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

describe('the background command row', () => {
  it('truncates the label and the command so Stop stays inside', async () => {
    wrapper = mount(TranscriptTaskCard, {
      props: { task, sessionId: 's1' },
      global: { stubs: { UiIcon: true }, mocks: { tt, formatClock: () => '1m 00s', formatDuration: () => '1m 00s' } }
    })
    await flushPromises()
    const row = wrapper.get('button').element.parentElement!
    const [label, command] = [...row.querySelectorAll('span, button')] as HTMLElement[]
    expect(label!.className).toContain('truncate')
    expect(label!.className).toContain('min-w-0')
    expect(command!.className).toContain('truncate')
    expect(command!.className).toContain('min-w-0')
    // The clock and Stop never shrink away.
    const stop = wrapper.get('button:last-child')
    expect(stop.text()).toBe('Stop')
    expect(stop.classes()).toContain('shrink-0')
  })
})
