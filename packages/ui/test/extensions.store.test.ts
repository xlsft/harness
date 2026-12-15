import { create } from '@bufbuild/protobuf'
import { DiscoverItemSchema } from '~/gen/harness/agent/v1/extensions_pb'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useExtensionsStore } from '~/stores/extensions.store'
import { ExtensionKind, type DiscoverExtensionsResponse } from '~/lib/extensions/types'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

describe('extension catalog', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('distinguishes an unavailable preview from a listing with inspectable contents', () => {
    const store = useExtensionsStore()
    expect(store.resolveListingContents(create(DiscoverItemSchema))).toBeUndefined()
    const listing = create(DiscoverItemSchema, { contents: { commands: ['audit'], panes: [{ title: 'Report' }] } })
    const preview = store.resolveListingContents(listing)
    expect(preview?.commands).toEqual(['audit'])
    expect(preview?.panes).toEqual([{ title: 'Report', pluginId: '', id: '', icon: '', page: '' }])
  })

  it('installs a listing in the requested project and keeps catalog metadata for approval', async () => {
    const store = useExtensionsStore()
    const api = useSessionStore().transport!.plugins()
    const install = vi.spyOn(api, 'install')
    const metadata = { category: 'Writing', publisher: 'Acme', tags: ['releases'], homepage: 'https://example.com', license: 'MIT' }
    const pluginId = 'release-notes@acme'
    const listing = create(DiscoverItemSchema, { ...metadata, pluginId })
    const row = await store.installListing(listing, '/project')
    expect(install).toHaveBeenCalledExactlyOnceWith(pluginId, '/project')
    expect(row).toMatchObject({ ...metadata, folder: '', plugin: { id: pluginId, approved: false } })
  })

  it('reuses plugin rows only for matching IDs and folders without replacing the visible list', async () => {
    const store = useExtensionsStore()
    const read = vi.spyOn(useSessionStore().transport!.extensions(), 'plugins')
    await store.load('plugins', '/first')
    const visible = store.plugins!
    const row = visible.groups[0]!.plugins[0]!
    expect(await store.findPlugin(row.plugin.id, '/first')).toBe(row)
    expect(read).toHaveBeenCalledOnce()
    expect(await store.findPlugin('missing', '/first')).toBeUndefined()
    await store.findPlugin(row.plugin.id, '/second')
    expect(read.mock.calls).toEqual([['/first'], ['/first'], ['/second']])
    expect(store.plugins).toBe(visible)
  })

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
