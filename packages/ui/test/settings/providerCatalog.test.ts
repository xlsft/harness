import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw, nextTick } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { useProviderCatalog } from '~/composables/settings/useProviderCatalog'
import type { ProviderList } from '~/lib/providers/types'
import { useProvidersStore } from '~/stores/providers.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  const api = session.transport.providers()
  return { session, store: useProvidersStore(), presets: vi.spyOn(api, 'presets'), list: vi.spyOn(api, 'list') }
}

it('shares concurrent catalog reads and reuses even empty preset lists across mutation refreshes', async () => {
  const { store, presets, list } = setup()
  presets.mockResolvedValue({ presets: [], protocols: [] })
  await Promise.all([store.readCatalog(), store.readCatalog()])
  expect(list).toHaveBeenCalledOnce()
  await store.readCatalog({ force: true })
  expect(list).toHaveBeenCalledTimes(2)
  expect(presets).toHaveBeenCalledOnce()
})

it('retries failed discovery and retires cached presets on a reconnect', async () => {
  const { session, store, presets } = setup()
  presets.mockRejectedValueOnce(new Error('offline'))
  await expect(store.readCatalog()).rejects.toThrow('offline')
  await store.readCatalog()
  const client = session.transport
  session.transport = null
  session.transport = client
  await store.readCatalog()
  expect(presets).toHaveBeenCalledTimes(3)
})

it('ignores late results after mutation, connection replacement or leaving the section', async () => {
  const { session, list } = setup()
  const pending = Promise.withResolvers<ProviderList>()
  list.mockReturnValueOnce(pending.promise)
  const scope = effectScope()
  const changed = vi.fn()
  const catalog = scope.run(() => useProviderCatalog('llm', changed))!
  await catalog.refresh()
  expect(changed).toHaveBeenCalledOnce()
  pending.resolve({ providers: [], types: [], canManageGlobal: false })
  await flushPromises()
  expect(changed).toHaveBeenCalledOnce()
  const old = Promise.withResolvers<ProviderList>()
  list.mockReturnValueOnce(old.promise)
  const previous = catalog.refresh()
  session.transport = markRaw(new MockTransport())
  await nextTick()
  old.reject(new Error('old server'))
  await previous
  await flushPromises()
  expect(catalog.error.value).toBe('')
  expect(changed).toHaveBeenCalledTimes(2)
  const last = catalog.refresh()
  scope.stop()
  await last
  expect(changed).toHaveBeenCalledTimes(2)
})
