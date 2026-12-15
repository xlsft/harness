import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useExtensionCatalog } from '~/composables/extensions/useExtensionCatalog'
import { ExtensionKind, type DiscoverExtensionsResponse, type ExtensionType, type ExtensionView } from '~/lib/extensions/types'
import { useExtensionsStore } from '~/stores/extensions.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function setup() {
  const session = useSessionStore()
  const client = markRaw(new MockTransport({ tick: 0 }))
  session.transport = client
  const store = useExtensionsStore()
  const read = vi.spyOn(store, 'load')
  const folders = vi.spyOn(store, 'listFolders')
  const type = ref<ExtensionType>('skills')
  const view = ref<ExtensionView>('discover')
  const cwd = ref<string>('/work')
  const scope = effectScope()
  const catalog = scope.run(() => useExtensionCatalog(type, view, cwd))!
  await vi.advanceTimersByTimeAsync(0)
  return { session, api: client.extensions(), catalog, scope, read, folders, type, view, cwd }
}

it('combines route and filter resets and never sends a pending Discover search to Yours', async () => {
  const { catalog, scope, read, type, view } = await setup()
  expect(read).toHaveBeenCalledOnce()
  catalog.query.value = 'old'
  catalog.sort.value = 'name'
  catalog.filter.hideInstalled = 'yes'
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
  read.mockClear()
  type.value = 'plugins'
  await vi.advanceTimersByTimeAsync(500)
  expect(read).toHaveBeenCalledExactlyOnceWith('plugins', '/work', expect.objectContaining({
    kind: ExtensionKind.PLUGIN, hideInstalled: false, sort: '', query: ''
  }))

  read.mockClear()
  catalog.query.value = 'pending'
  await nextTick()
  view.value = 'yours'
  await nextTick()
  catalog.query.value = 'local'
  catalog.filter.state = 'attention'
  await vi.advanceTimersByTimeAsync(500)
  expect(read).toHaveBeenCalledExactlyOnceWith('plugins', '/work', undefined)
  scope.stop()
})

it('uses the latest text immediately on filter and explicit refresh without a second read', async () => {
  const { catalog, scope, read } = await setup()
  read.mockClear()
  catalog.query.value = 'doc'
  await nextTick()
  catalog.filter.category = 'tools'
  await vi.advanceTimersByTimeAsync(500)
  expect(read).toHaveBeenCalledExactlyOnceWith('skills', '/work', expect.objectContaining({ query: 'doc', category: 'tools' }))
  read.mockClear()
  catalog.query.value = 'docs'
  await nextTick()
  await Promise.all([catalog.load({ refresh: true }), catalog.load({ refresh: true })])
  await vi.advanceTimersByTimeAsync(500)
  expect(read).toHaveBeenCalledExactlyOnceWith('skills', '/work', expect.objectContaining({ query: 'docs', refresh: true }))
  scope.stop()
})

it('hides a completed obsolete search while the next one is waiting', async () => {
  const { catalog, api, scope } = await setup()
  const previous = catalog.discover.value!
  const delayed = Promise.withResolvers<DiscoverExtensionsResponse>()
  const discover = vi.spyOn(api, 'discover').mockReturnValueOnce(delayed.promise)
  catalog.query.value = 'first'
  await vi.advanceTimersByTimeAsync(250)
  catalog.query.value = 'second'
  await nextTick()
  delayed.resolve(previous)
  await vi.advanceTimersByTimeAsync(249)
  expect(catalog.discover.value).toBeUndefined()
  expect(discover).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1)
  expect(catalog.discover.value).toBeDefined()
  expect(discover).toHaveBeenCalledTimes(2)
  scope.stop()
})

it('reconnects once and ignores folders and action failures from the old connection', async () => {
  const { catalog, session, scope, read, folders } = await setup()
  const old = Promise.withResolvers<string[]>()
  folders.mockReturnValueOnce(old.promise).mockResolvedValueOnce(['/active'])
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  await nextTick()
  const pending = Promise.withResolvers<undefined>()
  const action = catalog.quietly(() => pending.promise)
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  old.resolve(['/stale'])
  pending.reject(new Error('Old connection'))
  await action
  await vi.advanceTimersByTimeAsync(0)
  expect(catalog.folders.value).toEqual(['/active'])
  expect(catalog.error.value).toBe('')
  expect(read).toHaveBeenCalledTimes(3)
  scope.stop()
})

it('discards an old folder read and cancels a search on disposal', async () => {
  const { catalog, api, scope, read, cwd } = await setup()
  const delayed = Promise.withResolvers<DiscoverExtensionsResponse>()
  vi.spyOn(api, 'discover').mockReturnValueOnce(delayed.promise)
  const pending = catalog.load({ refresh: true })
  const current = catalog.capture()
  cwd.value = '/other'
  await vi.advanceTimersByTimeAsync(0)
  delayed.reject(new Error('Previous folder'))
  await pending
  expect(current()).toBe(false)
  expect(catalog.error.value).toBe('')
  expect(catalog.discover.value).toBeDefined()
  read.mockClear()
  catalog.query.value = 'closing'
  await nextTick()
  scope.stop()
  await vi.advanceTimersByTimeAsync(500)
  expect(read).not.toHaveBeenCalled()
})
