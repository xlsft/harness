// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useTerminalTabs } from '~/composables/useTerminalTabs'
import type { TerminalInfo, TerminalTicket } from '~/lib/terminal/types'
import type { ShowTarget } from '~/lib/session/types'

const request = ref<{ cwd: string, n: number } | null>(null)
const target = ref<ShowTarget | null>(null)
const closePane = vi.fn()
const notify = vi.fn()
const store = {
  connected: true,
  list: vi.fn<(sessionId: string) => Promise<TerminalInfo[]>>(),
  create: vi.fn<(sessionId: string, cwd?: string) => Promise<TerminalTicket>>(),
  close: vi.fn<(id: string) => Promise<void>>()
}

vi.mock('~/stores/terminal.store', () => ({ useTerminalStore: () => store }))
vi.mock('~/composables/useShow', () => ({ useShow: () => ({ target }) }))
vi.mock('~/composables/useTerminalRequests', () => ({ useTerminalRequests: () => ({ request }) }))
vi.mock('~/composables/usePanes', () => ({ usePanes: () => ({ closePane }) }))

function terminal(id: string, sessionId = 'a'): TerminalInfo {
  return { id, sessionId, title: id, cwd: '/work/' + id, running: true, shell: 'sh', pid: 1, createdAt: '', cols: 80, rows: 24 }
}

let unmount: () => void
function mountTabs() {
  const session = ref({ id: 'a', remote: false })
  let tabs!: ReturnType<typeof useTerminalTabs>
  const wrapper = mount(defineComponent({
    setup() {
      tabs = useTerminalTabs(() => session.value)
      return () => null
    }
  }))
  unmount = () => wrapper.unmount()
  return { ...tabs, session }
}

beforeEach(() => {
  vi.stubGlobal('useToast', () => ({ add: notify }))
  vi.stubGlobal('tt', (label: string) => label)
  store.list.mockResolvedValue([])
  store.create.mockResolvedValue({ terminal: terminal('new'), ticket: 'ticket' })
  store.close.mockResolvedValue(undefined)
})

afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  request.value = null
  target.value = null
})

it('creates a shell only for an empty local session and keeps it on unmount', async () => {
  const { tab } = mountTabs()
  await flushPromises()
  expect(store.create).toHaveBeenCalledExactlyOnceWith('a', undefined)
  expect(tab.value?.ticket).toBe('ticket')
  unmount()
  expect(store.close).not.toHaveBeenCalled()
})

it('restores the last tab and selects its neighbor before closing the last shell', async () => {
  store.list.mockResolvedValue([terminal('one'), terminal('two')])
  const { tab, closeTab } = mountTabs()
  await flushPromises()
  expect(store.create).not.toHaveBeenCalled()
  expect(tab.value?.info.id).toBe('two')
  await closeTab('two')
  expect(tab.value?.info.id).toBe('one')
  expect(closePane).not.toHaveBeenCalled()
  await closeTab('one')
  expect(closePane).toHaveBeenCalledExactlyOnceWith('terminal')
})

it('restarts an exited shell in its original folder and forgets the old tab', async () => {
  store.list.mockResolvedValue([{ ...terminal('old'), running: false, exitCode: 1 }])
  const { tab, restart, state } = mountTabs()
  await flushPromises()
  expect(tab.value?.exitCode).toBe(1)
  await restart()
  expect(store.create).toHaveBeenCalledExactlyOnceWith('a', '/work/old')
  expect(store.close).toHaveBeenCalledExactlyOnceWith('old')
  expect(state.value.tabs).toHaveLength(1)
  expect(tab.value?.info.id).toBe('new')
})
