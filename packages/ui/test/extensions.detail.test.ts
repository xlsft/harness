// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Detail, { type DetailTarget } from '~/components/extensions/Detail.vue'
import { DiscoverItemSchema, ExtensionConnectorSchema, GetExternalSkillResponseSchema, type GetExternalSkillResponse } from '~/gen/harness/agent/v1/extensions_pb'
import { InspectMcpServerResponseSchema, McpServerState, type InspectMcpServerResponse } from '~/gen/harness/agent/v1/mcp_pb'
import { PluginSchema, PluginStatus } from '~/gen/harness/agent/v1/plugins_pb'
import { pluginFromProto } from '~/lib/plugins/connect'
import { tt } from '~~/modules/locales/runtime'

const connection = reactive({ version: 1 })
const store = {
  get connected() { return connection.version !== 0 },
  getExternal: vi.fn(),
  updatePlugin: vi.fn(),
  listPlugins: vi.fn(),
  inspectServer: vi.fn()
}
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  connection.version = 1
  for (const [name, value] of Object.entries({ tt, ref, computed, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useExtensionsStore', () => store)
  vi.stubGlobal('usePluginPane', () => ({ refresh: vi.fn() }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function mountDetail(target: DetailTarget) {
  return mount(Detail, {
    props: { target, cwd: '/project', canManageOrg: false },
    global: {
      mocks: { tt },
      stubs: {
        ExtensionsSheet: { template: '<div><slot /><slot name="actions" /></div>' },
        ExtensionsAudits: true, ExtensionsContents: true, ExtensionsMcpForm: true, SettingsLink: true,
        ExtensionsMcpServer: { props: ['inspecting', 'inspection'], template: '<span>{{ inspecting ? "pending" : "idle" }}</span>' },
        UiCard: true,
        UiButton: { template: '<button><slot /></button>' },
        UiNotice: { template: '<div role="alert"><slot /></div>' }
      }
    }
  })
}

function listing(): DetailTarget {
  return { kind: 'discover', item: create(DiscoverItemSchema, { name: 'one', externalId: 'one' }) }
}

it('invalidates an inspected hash immediately on disconnect and fetches it from the next device', async () => {
  store.getExternal
    .mockResolvedValueOnce(create(GetExternalSkillResponseSchema, { hash: 'first-hash' }))
    .mockResolvedValueOnce(create(GetExternalSkillResponseSchema, { hash: 'next-hash' }))
  const sheet = mountDetail(listing())
  await flushPromises()
  expect(sheet.text()).toContain('first-hash')
  connection.version = 0
  await nextTick()
  expect(sheet.text()).not.toContain('first-hash')
  expect(sheet.get('button').attributes('disabled')).toBeDefined()
  expect(store.getExternal).toHaveBeenCalledOnce()
  connection.version = 2
  await flushPromises()
  expect(sheet.text()).toContain('next-hash')
  expect(sheet.get('button').attributes('disabled')).toBeUndefined()
})

it('drops a late response after replacing a connection without a disconnected interval', async () => {
  const stale = Promise.withResolvers<GetExternalSkillResponse>()
  store.getExternal.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(create(GetExternalSkillResponseSchema, { hash: 'fresh' }))
  const sheet = mountDetail(listing())
  connection.version = 2
  await flushPromises()
  stale.resolve(create(GetExternalSkillResponseSchema, { hash: 'obsolete' }))
  await flushPromises()
  expect(sheet.text()).toContain('fresh')
  expect(sheet.text()).not.toContain('obsolete')
})

it('does not clear the current connector inspector or show an earlier folder’s failure', async () => {
  const stale = Promise.withResolvers<InspectMcpServerResponse>()
  const current = Promise.withResolvers<InspectMcpServerResponse>()
  store.inspectServer.mockReturnValueOnce(stale.promise).mockReturnValueOnce(current.promise)
  const row = create(ExtensionConnectorSchema, { entry: { server: { id: 'connector' }, state: McpServerState.READY } })
  const sheet = mountDetail({ kind: 'connector', row })
  await sheet.setProps({ cwd: '/new' })
  expect(store.inspectServer).toHaveBeenLastCalledWith('connector', '/new')
  stale.reject(new Error('obsolete'))
  await flushPromises()
  expect(sheet.find('[role="alert"]').exists()).toBe(false)
  expect(sheet.text()).toContain('pending')
  current.resolve(create(InspectMcpServerResponseSchema))
  await flushPromises()
  expect(sheet.text()).toContain('idle')
})

it('keeps the update result visible after refreshing the plugin', async () => {
  const plugin = pluginFromProto(create(PluginSchema, { id: 'test', approved: true, status: PluginStatus.ACTIVE }))
  store.updatePlugin.mockResolvedValue({ note: 'Already up to date' })
  store.listPlugins.mockResolvedValue({ plugins: [plugin] })
  const sheet = mountDetail({
    kind: 'plugin',
    row: { plugin, tags: [], category: '', publisher: '', homepage: '', license: '', folder: '' }
  })
  await sheet.findAll('button').find(button => button.text() === 'Update')!.trigger('click')
  await flushPromises()
  expect(store.updatePlugin).toHaveBeenCalledWith('test', '/project')
  expect(sheet.text()).toContain('Already up to date')
})
