import { McpService } from '~/gen/harness/mcp/v1/mcp_pb'
import { CreateMcpServerResponseSchema, SetMcpServerApprovalResponseSchema } from '~/gen/harness/agent/v1/mcp_pb'
import { GetOAuthFlowResponse_State, McpServerSource, McpServerState } from '~/lib/mcp/types'
import { useEnterpriseStore } from '~/stores/enterprise.store'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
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

  it('applies the reviewed plugin hash to the current connection only', async () => {
    const store = useExtensionsStore()
    const id = 'format-tools@acme'
    const read = async () => (await store.listPlugins('')).plugins.find(plugin => plugin.id === id)
    const original = await read()
    expect(original?.approved).toBe(false)
    await expect(store.setPluginApproval({ id, approved: true, contentHash: 'stale' })).rejects.toThrow('changed')
    await store.setPluginApproval({ id, approved: true, contentHash: original!.contentHash })
    expect((await read())?.approved).toBe(true)
    useSessionStore().transport = markRaw(new MockTransport())
    expect((await read())?.approved).toBe(false)
  })

  it('checks the same server version for form edits and connector toggles', async () => {
    const store = useExtensionsStore()
    const mcp = useSessionStore().transport!.rpc(AgentService)
    const base = (await mcp.listMcpServers({})).servers.find(entry => entry.server?.name === 'tracker')!.server!
    const empty = { set: {}, remove: [] }
    const update = vi.spyOn(mcp, 'updateMcpServer')
    const saved = await store.setServerEnabled(base, false)
    expect(update).toHaveBeenCalledWith({ server: expect.objectContaining({ id: base.id, enabled: false }), secrets: empty, baseVersion: base.version })
    expect(saved?.server?.enabled).toBe(false)
    expect(base.enabled).toBe(true)
    await expect(store.setServerEnabled(base, true)).rejects.toThrow('Someone else changed')
    await expect(store.saveServer(base, { ...base, name: 'edited' }, empty)).rejects.toThrow('Someone else changed')
  })

  it('rejects missing entries on connector creation and approval', async () => {
    const store = useExtensionsStore()
    const agent = useSessionStore().transport!.rpc(AgentService)
    vi.spyOn(agent, 'createMcpServer').mockResolvedValueOnce(create(CreateMcpServerResponseSchema))
    vi.spyOn(agent, 'setMcpServerApproval').mockResolvedValueOnce(create(SetMcpServerApprovalResponseSchema))
    await expect(store.createServer(McpServerSource.DEVICE, {}, { set: {}, remove: [] })).rejects.toThrow('the client returned no server')
    await expect(store.setServerApproval('id', '/work', true)).rejects.toThrow('the client returned no server')
  })

  it('shares connector sign-in state between the core and agent services', async () => {
    const store = useExtensionsStore()
    const agent = useSessionStore().transport!.rpc(AgentService)
    const state = async () => (await agent.listMcpServers({})).servers.find(row => row.server?.id === 'mcp_docs')?.state
    const flow = await store.startOAuth({ serverId: 'mcp_docs' })
    expect(flow).toMatchObject({ flowId: expect.any(String), authorizationUrl: expect.stringContaining(flow.flowId) })
    expect(await store.getOAuthFlow({ flowId: flow.flowId })).toMatchObject({ state: GetOAuthFlowResponse_State.COMPLETED, errorMessage: '' })
    expect(await state()).toBe(McpServerState.READY)
    await store.revokeAuth({ serverId: 'mcp_docs' })
    expect(await state()).toBe(McpServerState.NEEDS_AUTH)
  })

  it('defaults the MCP audit page size only when the caller omits it', async () => {
    const audit = vi.spyOn(useSessionStore().transport!.rpc(McpService), 'listAudit')
    const enterprise = useEnterpriseStore()
    const page = await enterprise.listMcpAudit({ action: 'oauth_completed' })
    expect(page.entries.map(entry => entry.serverId)).toEqual(['mcp_docs'])
    expect(audit).toHaveBeenCalledWith({ action: 'oauth_completed', serverId: '', limit: 50, cursor: '' })
    await enterprise.listMcpAudit({ serverId: 'mcp_docs', limit: 0, cursor: 'next' })
    expect(audit).toHaveBeenLastCalledWith({ action: '', serverId: 'mcp_docs', limit: 0, cursor: 'next' })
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

  it('paginates mixed results without requesting a nonexistent results source', async () => {
    const store = useExtensionsStore()
    const api = useSessionStore().transport!.rpc(ExtensionsService)
    await store.loadCatalog('/first', '', false)
    const read = vi.spyOn(api, 'discoverExtensions')
    expect(store.listings.connectors?.sections[0]?.nextCursor).toBe('more')
    await store.loadMore('more', 'results')
    expect(read.mock.calls[0]![0]).toMatchObject({ cursor: 'more', hideInstalled: true, section: undefined })
    expect(store.listings.connectors?.sections[0]?.nextCursor).toBe('')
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
