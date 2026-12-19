import { create } from '@bufbuild/protobuf'
import { DeleteProviderRequestSchema } from '~/gen/harness/llm/v1/providers_pb'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw, nextTick } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { useProviderCatalog } from '~/composables/settings/useProviderCatalog'
import type { ProviderList } from '~/lib/providers/types'
import { useProvidersStore } from '~/stores/providers.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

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

it('uses generated provider actions on each active connection and preserves price presence', async () => {
  const { session, store } = setup()
  for (const id of ['first', 'next']) {
    const transport = markRaw(new MockTransport())
    session.transport = transport
    const api = transport.providers()
    const remove = vi.spyOn(api, 'remove').mockResolvedValue(undefined)
    const price = vi.spyOn(api, 'setModelPricing').mockResolvedValue(undefined)
    const test = vi.spyOn(api, 'test').mockResolvedValue({ ok: true, message: id, modelCount: 0 })
    expect((await store.testProvider({ providerId: id })).message).toBe(id)
    expect(test).toHaveBeenCalledExactlyOnceWith(id)
    await store.setModelPricing({ modelId: id, pricing: { input: 0, output: 0 } })
    await store.setModelPricing({ modelId: id })
    expect(price).toHaveBeenNthCalledWith(1, id, expect.objectContaining({ input: 0, output: 0 }))
    expect(price).toHaveBeenNthCalledWith(2, id, null)
    await store.deleteProvider({ id })
    expect(remove).toHaveBeenCalledExactlyOnceWith(id, create(DeleteProviderRequestSchema, { id }))
  }
})
