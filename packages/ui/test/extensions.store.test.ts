import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useExtensionsStore } from '~/stores/extensions.store'
import { ExtensionKind, type DiscoverExtensionsResponse } from '~/lib/extensions/types'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

describe('extension catalog', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('useSessionStore', useSessionStore)
    useSessionStore().transport = markRaw(new MockTransport())
  })

  afterEach(() => vi.unstubAllGlobals())

  it('does not append a delayed section to another folder', async () => {
    const store = useExtensionsStore()
    const api = useSessionStore().transport!.extensions()
    const query = { kind: ExtensionKind.CONNECTOR }
    await store.load('connectors', '/first', query)
    const delayed = Promise.withResolvers<DiscoverExtensionsResponse>()
    const call = vi.spyOn(api, 'discover').mockReturnValueOnce(delayed.promise)
    const pending = store.loadMore('more', 'registry')
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/first', cursor: 'more' }))
    await store.load('connectors', '/second', query)
    const current = store.discover
    delayed.resolve(await api.discover({ ...query, cursor: 'more' }))
    await pending
    expect(store.discover).toBe(current)
  })
})
