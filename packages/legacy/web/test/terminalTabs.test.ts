// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useTerminalTabs } from '~/composables/terminal/useTerminalTabs'
import { create, type MessageInitShape } from '@bufbuild/protobuf'
import { TerminalInfoSchema, type TerminalInfo, type CreateTerminalResponseSchema } from '~/gen/harness/agent/v1/terminal_pb'
import type { ShowTarget } from '~/lib/session/types'

const request = ref<{ cwd: string, n: number } | null>(null)
const target = ref<ShowTarget | null>(null)
const closePane = vi.fn()
const notify = vi.fn()
const connection = reactive({ version: 1 })
const store = {
  list: vi.fn<(sessionId: string) => Promise<TerminalInfo[]>>(),
  create: vi.fn<(sessionId: string, cwd?: string) => Promise<MessageInitShape<typeof CreateTerminalResponseSchema>>>(),
  killTerminal: vi.fn<(request: { terminalId: string }) => Promise<void>>()
}

vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/terminal.store', () => ({ useTerminalStore: () => store }))
vi.mock('~/composables/panes/useShow', () => ({ useShow: () => ({ target }) }))
vi.mock('~/composables/terminal/useTerminalRequests', () => ({ useTerminalRequests: () => ({ request }) }))
vi.mock('~/composables/panes/usePanes', () => ({ usePanes: () => ({ closePane }) }))

function terminal(id: string, sessionId = 'a'): TerminalInfo {
  return create(TerminalInfoSchema, { terminalId: id, sessionId, title: id, cwd: '/work/' + id, running: true, shell: 'sh', pid: 1, cols: 80, rows: 24 })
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
  connection.version = 1
  vi.stubGlobal('useToast', () => ({ add: notify }))
  vi.stubGlobal('tt', (label: string) => label)
  store.list.mockResolvedValue([])
  store.create.mockResolvedValue({ terminal: terminal('new'), ticket: 'ticket' })
  store.killTerminal.mockResolvedValue(undefined)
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
  expect(store.killTerminal).not.toHaveBeenCalled()
})

it('restores the last tab and selects its neighbor before closing the last shell', async () => {
  store.list.mockResolvedValue([terminal('one'), terminal('two')])
  const { tab, closeTab } = mountTabs()
  await flushPromises()
  expect(store.create).not.toHaveBeenCalled()
  expect(tab.value?.info.terminalId).toBe('two')
  await closeTab('two')
  expect(tab.value?.info.terminalId).toBe('one')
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
  expect(store.killTerminal).toHaveBeenCalledExactlyOnceWith({ terminalId: 'old' })
  expect(state.value.tabs).toHaveLength(1)
  expect(tab.value?.info.terminalId).toBe('new')
})

it.each(['list first', 'create first'])('opens one shell in the requested folder when the session is empty (%s)', async (order) => {
  const list = Promise.withResolvers<TerminalInfo[]>()
  const created = Promise.withResolvers<MessageInitShape<typeof CreateTerminalResponseSchema>>()
  store.list.mockReturnValue(list.promise)
  store.create.mockReturnValue(created.promise)
  request.value = { cwd: '/project', n: 1 }
  const { state, tab } = mountTabs()
  if (order === 'list first') {
    list.resolve([])
    await flushPromises()
  }
  created.resolve({ terminal: terminal('cwd'), ticket: 'first' })
  await flushPromises()
  if (order === 'create first') list.resolve([])
  await flushPromises()
  expect(request.value).toBeNull()
  expect(store.create).toHaveBeenCalledExactlyOnceWith('a', '/project')
  expect(state.value.tabs.map(t => t.info.terminalId)).toEqual(['cwd'])
  expect(tab.value?.ticket).toBe('first')
})

it('merges a created tab already present in a list response without losing the ticket', async () => {
  const created = Promise.withResolvers<MessageInitShape<typeof CreateTerminalResponseSchema>>()
  store.list.mockResolvedValue([terminal('one'), terminal('new')])
  store.create.mockReturnValue(created.promise)
  request.value = { cwd: '/project', n: 1 }
  const { state, tab } = mountTabs()
  await flushPromises()
  created.resolve({ terminal: terminal('new'), ticket: 'once' })
  await flushPromises()
  expect(state.value.tabs).toHaveLength(2)
  expect(tab.value?.ticket).toBe('once')
})

it('resets tabs on a remote switch and ignores a failed create from a previous visit', async () => {
  const created = Promise.withResolvers<MessageInitShape<typeof CreateTerminalResponseSchema>>()
  store.list.mockResolvedValue([terminal('one')])
  store.create.mockReturnValue(created.promise)
  const { session, state, create } = mountTabs()
  await flushPromises()
  const pending = create()
  session.value = { id: 'b', remote: true }
  await flushPromises()
  expect(store.list).toHaveBeenCalledTimes(1)
  expect(state.value.tabs).toEqual([])
  expect(state.value.selected).toBeUndefined()
  session.value = { id: 'a', remote: false }
  await flushPromises()
  created.reject(new Error('old session'))
  await pending
  expect(state.value.error).toBeUndefined()
})

it('ignores a stale list failure even after returning to the same session', async () => {
  const first = Promise.withResolvers<TerminalInfo[]>()
  store.list.mockReturnValueOnce(first.promise).mockResolvedValue([terminal('latest')])
  const { session, tab, state } = mountTabs()
  session.value = { id: 'b', remote: true }
  await flushPromises()
  session.value = { id: 'a', remote: false }
  await flushPromises()
  first.reject(new Error('old failure'))
  await flushPromises()
  expect(state.value.error).toBeUndefined()
  expect(tab.value?.info.terminalId).toBe('latest')
})

it('keeps the most recent requested tab when an older reveal finishes later', async () => {
  const older = Promise.withResolvers<TerminalInfo[]>()
  store.list.mockResolvedValueOnce([terminal('one')]).mockReturnValueOnce(older.promise)
  const { selected } = mountTabs()
  await flushPromises()
  target.value = { kind: 'terminal', terminalId: 'two' }
  await flushPromises()
  target.value = { kind: 'terminal', terminalId: 'one' }
  await flushPromises()
  older.resolve([terminal('two')])
  await flushPromises()
  expect(selected.value).toBe('one')
  expect(notify).not.toHaveBeenCalled()
})

it('does not restore a closed tab from an overlapping reveal', async () => {
  const list = Promise.withResolvers<TerminalInfo[]>()
  store.list.mockResolvedValueOnce([terminal('one'), terminal('two')]).mockReturnValueOnce(list.promise)
  const { state, closeTab } = mountTabs()
  await flushPromises()
  target.value = { kind: 'terminal', terminalId: 'three' }
  await flushPromises()
  await closeTab('one')
  list.resolve([terminal('one'), terminal('two'), terminal('three')])
  await flushPromises()
  expect(state.value.tabs.map(t => t.info.terminalId)).toEqual(['two', 'three'])
  expect(state.value.selected).toBe('three')
})

it('does not close a different pane when a previous session finishes closing its final tab', async () => {
  const closing = Promise.withResolvers<undefined>()
  store.list.mockResolvedValueOnce([terminal('old')])
  store.killTerminal.mockReturnValueOnce(closing.promise)
  const { session, closeTab } = mountTabs()
  await flushPromises()
  const closed = closeTab('old')
  session.value = { id: 'b', remote: true }
  await flushPromises()
  closing.resolve(undefined)
  await closed
  expect(closePane).not.toHaveBeenCalled()
})

it('drops a late empty list on unmount before it can launch a default shell', async () => {
  const list = Promise.withResolvers<TerminalInfo[]>()
  store.list.mockReturnValueOnce(list.promise)
  mountTabs()
  unmount()
  list.resolve([])
  await flushPromises()
  expect(store.create).not.toHaveBeenCalled()
})

it('keeps the pane open when another shell is starting as the final tab closes', async () => {
  const created = Promise.withResolvers<MessageInitShape<typeof CreateTerminalResponseSchema>>()
  store.list.mockResolvedValueOnce([terminal('one')])
  store.create.mockReturnValueOnce(created.promise)
  const { tab, create, closeTab } = mountTabs()
  await flushPromises()
  const pending = create('/project')
  await closeTab('one')
  expect(closePane).not.toHaveBeenCalled()
  created.resolve({ terminal: terminal('next'), ticket: 'ticket' })
  await pending
  expect(tab.value?.info.terminalId).toBe('next')
})

it('keeps a manual selection when creation completes later', async () => {
  const created = Promise.withResolvers<MessageInitShape<typeof CreateTerminalResponseSchema>>()
  store.list.mockResolvedValueOnce([terminal('one'), terminal('two')])
  store.create.mockReturnValueOnce(created.promise)
  const { selected, create, state } = mountTabs()
  await flushPromises()
  const pending = create()
  selected.value = 'one'
  created.resolve({ terminal: terminal('new'), ticket: 'ticket' })
  await pending
  expect(selected.value).toBe('one')
  expect(state.value.tabs.map(t => t.info.terminalId)).toEqual(['one', 'two', 'new'])
})

it('deduplicates restart and preserves the exited shell after a failed replacement', async () => {
  store.list.mockResolvedValueOnce([{ ...terminal('old'), running: false, exitCode: 1 }])
  store.create.mockRejectedValueOnce(new Error('unavailable'))
  const { restart, tab, state } = mountTabs()
  await flushPromises()
  await Promise.all([restart(), restart()])
  expect(store.create).toHaveBeenCalledTimes(1)
  expect(store.killTerminal).not.toHaveBeenCalled()
  expect(tab.value?.info.terminalId).toBe('old')
  expect(tab.value?.restarting).toBeUndefined()
  expect(state.value.error).toBe('unavailable')
})

it('retires pending creates and old tab IDs when the client changes without a disconnected render', async () => {
  store.list.mockResolvedValueOnce([terminal('before')]).mockResolvedValueOnce([terminal('after')])
  const created = Promise.withResolvers<MessageInitShape<typeof CreateTerminalResponseSchema>>()
  store.create.mockReturnValueOnce(created.promise)
  const { state, tab, create, closeTab } = mountTabs()
  await flushPromises()
  const pending = create('/previous')
  connection.version++
  await closeTab('before')
  expect(store.killTerminal).not.toHaveBeenCalled()
  created.resolve({ terminal: terminal('old'), ticket: 'obsolete' })
  await pending
  await flushPromises()
  expect(tab.value?.info.terminalId).toBe('after')
  expect(state.value.tabs.map(item => item.info.terminalId)).toEqual(['after'])
  expect(closePane).not.toHaveBeenCalled()
})

it('discards an old empty list before it can start a shell on the replacement connection', async () => {
  const pending = Promise.withResolvers<TerminalInfo[]>()
  store.list.mockReturnValueOnce(pending.promise).mockResolvedValueOnce([terminal('restored')])
  const { tab } = mountTabs()
  connection.version = 0
  connection.version = 2
  pending.resolve([])
  await flushPromises()
  expect(store.create).not.toHaveBeenCalled()
  expect(tab.value?.info.terminalId).toBe('restored')
})
