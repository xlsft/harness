import { create } from '@bufbuild/protobuf'
import { DiscoverItemSchema, ExtensionsService } from '~/gen/harness/agent/v1/extensions_pb'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useExtensionsStore } from '~/stores/extensions.store'
import { ExtensionKind, type DiscoverExtensionsResponse } from '~/lib/extensions/types'
import { MockTransport } from '~~/test/fixtures/transport'

describe('extension catalog', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('checks the same server version for form edits and connector toggles', async () => {
    const store = useExtensionsStore()
    const mcp = useSessionStore().transport!.mcp()
    const base = (await mcp.list()).servers.find(entry => entry.server?.name === 'tracker')!.server!
    const empty = { set: {}, remove: [] }
    const update = vi.spyOn(mcp, 'update')
    const saved = await store.setServerEnabled(base, false)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ id: base.id, enabled: false }), empty, base.version)
    expect(saved?.server?.enabled).toBe(false)
    expect(base.enabled).toBe(true)
    await expect(store.setServerEnabled(base, true)).rejects.toThrow('Someone else changed')
    await expect(store.saveServer(base, { ...base, name: 'edited' }, empty)).rejects.toThrow('Someone else changed')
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
    const read = vi.spyOn(useSessionStore().transport!.rpc(ExtensionsService), 'listExtensionPlugins')
    await store.load('plugins', '/first')
    const visible = store.plugins!
    const row = visible.groups[0]!.plugins[0]!
    expect(await store.findPlugin(row.plugin.id, '/first')).toBe(row)
    expect(read).toHaveBeenCalledOnce()
    expect(await store.findPlugin('missing', '/first')).toBeUndefined()
    await store.findPlugin(row.plugin.id, '/second')
    expect(read.mock.calls).toEqual([[{ cwd: '/first' }], [{ cwd: '/first' }], [{ cwd: '/second' }]])
    expect(store.plugins).toBe(visible)
  })

  it('shares a pending section page and permits a retry after both readers see a failure', async () => {
    const store = useExtensionsStore()
    const api = useSessionStore().transport!.rpc(ExtensionsService)
    await store.load('connectors', '/first', { kind: ExtensionKind.CONNECTOR, refresh: true })
    const delayed = Promise.withResolvers<DiscoverExtensionsResponse>()
    const read = vi.spyOn(api, 'discoverExtensions').mockReturnValueOnce(delayed.promise)
    const readers = Promise.allSettled([store.loadMore('more', 'registry'), store.loadMore('more', 'registry')])
    delayed.reject(new Error('registry unavailable'))
    expect((await readers).map(result => result.status)).toEqual(['rejected', 'rejected'])
    expect(read).toHaveBeenCalledOnce()
    await store.loadMore('more', 'registry')
    expect(read).toHaveBeenCalledTimes(2)
    expect(read.mock.calls[1]![0].refresh).toBeUndefined()
    expect(store.discover?.sections.find(section => section.key === 'registry')?.nextCursor).toBe('')
  })

  it('keeps the new folder page pending when the previous folder finishes first', async () => {
    const store = useExtensionsStore()
    const api = useSessionStore().transport!.rpc(ExtensionsService)
    const query = { kind: ExtensionKind.CONNECTOR }
    const page = await api.discoverExtensions({ ...query, cursor: 'more' })
    await store.load('connectors', '/first', query)
    const previous = Promise.withResolvers<DiscoverExtensionsResponse>()
    const current = Promise.withResolvers<DiscoverExtensionsResponse>()
    const read = vi.spyOn(api, 'discoverExtensions').mockReturnValueOnce(previous.promise)
    const stale = store.loadMore('more', 'registry')
    await store.load('connectors', '/second', query)
    read.mockReturnValueOnce(current.promise)
    const pending = store.loadMore('more', 'registry')
    previous.resolve(page)
    await stale
    const joined = store.loadMore('more', 'registry')
    current.resolve(page)
    await Promise.all([pending, joined])
    expect(read.mock.calls.map(([request]) => request.cwd)).toEqual(['/first', '/second', '/second'])
  })

  it('does not append a delayed section to another folder', async () => {
    const store = useExtensionsStore()
    const api = useSessionStore().transport!.rpc(ExtensionsService)
    const query = { kind: ExtensionKind.CONNECTOR }
    await store.load('connectors', '/first', query)
    const delayed = Promise.withResolvers<DiscoverExtensionsResponse>()
    const call = vi.spyOn(api, 'discoverExtensions').mockReturnValueOnce(delayed.promise)
    const pending = store.loadMore('more', 'registry')
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/first', cursor: 'more' }))
    await store.load('connectors', '/second', query)
    const current = store.discover
    delayed.resolve(await api.discoverExtensions({ ...query, cursor: 'more' }))
    await pending
    expect(store.discover).toBe(current)
  })
})
