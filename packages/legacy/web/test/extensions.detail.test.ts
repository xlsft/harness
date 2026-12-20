// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePluginActions } from '~/composables/extensions/usePluginActions'
import { useSkillActions } from '~/composables/extensions/useSkillActions'
import { extensionCommands } from '~/lib/extensions/commands'
import { useExtensionRemoval } from '~/composables/extensions/useExtensionRemoval'
import YoursPlugins from '~/components/extensions/YoursPlugins.vue'
import type { ExtensionPluginVM } from '~/lib/extensions/types'
import Detail, { type DetailTarget } from '~/components/extensions/Detail.vue'
import { DiscoverItemSchema, ExtensionConnectorSchema, ExtensionMarketplaceSchema, ExtensionSkillSchema, GetExternalSkillResponseSchema, GetSkillDetailResponseSchema, InstalledExternalSkillSchema, type GetExternalSkillResponse, type GetSkillDetailResponse } from '~/gen/harness/agent/v1/extensions_pb'
import { InspectMcpServerResponseSchema, McpServerState, type InspectMcpServerResponse } from '~/gen/harness/agent/v1/mcp_pb'
import { PluginSchema, PluginStatus } from '~/gen/harness/agent/v1/plugins_pb'
import { pluginFromProto } from '~/lib/plugins/connect'
import { tt } from '~~/modules/locales/runtime'
import { isDesktop, revealInFolder } from '~~/modules/platform/desktop'

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: vi.fn(), revealInFolder: vi.fn() }))

const toast = vi.fn()
const connection = reactive({ version: 1 })
const store = {
  get connected() { return connection.version !== 0 },
  getSkillDetail: vi.fn(),
  getExternalSkill: vi.fn(),
  resolveListingContents: vi.fn(),
  installListing: vi.fn(),
  installExternalSkill: vi.fn(),
  setPluginApproval: vi.fn(),
  setSkillEnabled: vi.fn(),
  setExternalSkillApproval: vi.fn(),
  updatePlugin: vi.fn(),
  listPlugins: vi.fn(),
  removeSkill: vi.fn(),
  removeExternalSkill: vi.fn(),
  addPluginMarketplace: vi.fn(),
  removePluginMarketplace: vi.fn(),
  inspectMcpServer: vi.fn()
}
vi.mock('~/stores/extensions.store', () => ({ useExtensionsStore: () => store }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  connection.version = 1
  for (const [name, value] of Object.entries({ tt, ref, computed, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useToast', () => ({ add: toast }))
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
        ExtensionsSheet: { props: ['footer'], methods: { close() { this.$emit('close') } }, template: '<div><header><slot name="header" /></header><slot /><footer v-if="footer"><slot name="actions" /></footer></div>' },
        ExtensionsAudits: true, ExtensionsContents: true, ExtensionsMcpForm: true, AppExternalLink: true,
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

it('stores the inspected hash and selects the returned skill without approving it', async () => {
  const external = create(InstalledExternalSkillSchema, { name: 'one', folder: '/skills/one', contentHash: 'stored' })
  store.getExternalSkill.mockResolvedValueOnce(create(GetExternalSkillResponseSchema, { hash: 'shown' }))
  store.installExternalSkill.mockResolvedValueOnce({ skill: external })
  const sheet = mountDetail(listing())
  await flushPromises()
  await sheet.get('button').trigger('click')
  await flushPromises()
  expect(store.installExternalSkill).toHaveBeenCalledWith({ id: 'one', hash: 'shown' })
  expect(sheet.emitted('target')).toEqual([[{ kind: 'skill', row: create(ExtensionSkillSchema, { external, folder: external.folder }) }]])
  expect(store.setExternalSkillApproval).not.toHaveBeenCalled()
  expect(sheet.emitted('changed')).toHaveLength(1)
})

it('invalidates an inspected hash immediately on disconnect and fetches it from the next device', async () => {
  store.getExternalSkill
    .mockResolvedValueOnce(create(GetExternalSkillResponseSchema, { hash: 'first-hash' }))
    .mockResolvedValueOnce(create(GetExternalSkillResponseSchema, { hash: 'next-hash' }))
  const sheet = mountDetail(listing())
  await flushPromises()
  expect(sheet.text()).toContain('first-hash')
  connection.version = 0
  await nextTick()
  expect(sheet.text()).not.toContain('first-hash')
  expect(sheet.get('button').attributes('disabled')).toBeDefined()
  expect(store.getExternalSkill).toHaveBeenCalledOnce()
  connection.version = 2
  await flushPromises()
  expect(sheet.text()).toContain('next-hash')
  expect(sheet.get('button').attributes('disabled')).toBeUndefined()
})

it('drops a late response after replacing a connection without a disconnected interval', async () => {
  const stale = Promise.withResolvers<GetExternalSkillResponse>()
  store.getExternalSkill.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(create(GetExternalSkillResponseSchema, { hash: 'fresh' }))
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
  store.inspectMcpServer.mockReturnValueOnce(stale.promise).mockReturnValueOnce(current.promise)
  const row = create(ExtensionConnectorSchema, { entry: { server: { id: 'connector' }, state: McpServerState.READY } })
  const sheet = mountDetail({ kind: 'connector', row })
  await sheet.setProps({ cwd: '/new' })
  expect(store.inspectMcpServer).toHaveBeenLastCalledWith({ serverId: 'connector', folder: '/new' })
  stale.reject(new Error('obsolete'))
  await flushPromises()
  expect(sheet.find('[role="alert"]').exists()).toBe(false)
  expect(sheet.text()).toContain('pending')
  current.resolve(create(InspectMcpServerResponseSchema))
  await flushPromises()
  expect(sheet.text()).toContain('idle')
})

function pluginRow(approved: boolean): ExtensionPluginVM {
  const plugin = pluginFromProto(create(PluginSchema, { id: 'test', approved, status: PluginStatus.ACTIVE, contentHash: 'viewed' }))
  return { plugin, tags: ['local'], category: '', publisher: 'author', homepage: '', license: '', folder: '' }
}

it('replaces managed actions on selection and hides the footer when none are available', async () => {
  const row = pluginRow(true)
  row.plugin.managed = true
  row.plugin.enabled = true
  const sheet = mountDetail({ kind: 'plugin', row })
  const buttons = sheet.get('footer').findAll('button')
  expect(buttons.map(button => button.text())).toEqual(['Take back approval', 'Turn off', 'Update', 'Pin'])
  expect(buttons[1]!.element.disabled).toBe(true)
  await sheet.setProps({ target: { kind: 'marketplace', market: create(ExtensionMarketplaceSchema, { managed: true }) } })
  expect(sheet.get('footer').text()).toBe('Update')
  await sheet.setProps({ target: { kind: 'skill', row: create(ExtensionSkillSchema, { blockedByPolicy: true, command: { switchable: true } }) } })
  expect(sheet.find('footer').exists()).toBe(false)
})

it('locks mutations during approval while keeping plugin navigation available', async () => {
  const delayed = Promise.withResolvers<undefined>()
  store.setExternalSkillApproval.mockReturnValueOnce(delayed.promise)
  const row = create(ExtensionSkillSchema, { external: { name: 'one', contentHash: 'shown' }, pluginId: 'test' })
  const sheet = mountDetail({ kind: 'skill', row })
  const buttons = sheet.get('footer').findAll('button')
  expect(buttons.map(button => button.text())).toEqual(['Approve on this device', 'Open its plugin', 'Remove'])
  await buttons[0]!.trigger('click')
  expect(buttons.map(button => button.element.disabled)).toEqual([true, false, true])
  await buttons[1]!.trigger('click')
  expect(sheet.emitted('open-plugin')).toEqual([['test']])
  delayed.resolve(undefined)
  await flushPromises()
  expect(buttons.every(button => !button.element.disabled)).toBe(true)
})

it('shows execution warnings only for listings and replaces their summary with installed details', async () => {
  const row = pluginRow(false)
  row.plugin.contents.allowedTools = ['Shell']
  row.plugin.description = 'Installed description'
  row.plugin.problems = ['Missing file']
  row.plugin.displayName = 'Installed plugin'
  store.resolveListingContents.mockReturnValue(row.plugin.contents)
  const item = create(DiscoverItemSchema, { pluginId: 'test', sourceLabel: 'Example catalog', description: 'Catalog description' })
  const sheet = mountDetail({ kind: 'discover', item })
  expect(sheet.get('header').text()).toContain('Example catalog')
  expect(sheet.text()).toContain('Catalog description')
  const contents = 'section[aria-label="What it holds"]'
  expect(sheet.get(contents).text()).toContain('It can run programs with your rights')
  await sheet.setProps({ target: { kind: 'plugin', row } })
  expect(sheet.get('header').text()).toContain('Installed plugin')
  expect(sheet.text()).not.toContain('Catalog description')
  expect(sheet.text()).toContain('Installed description')
  expect(sheet.findAll(contents)).toHaveLength(1)
  expect(sheet.get(contents).text()).not.toContain('It can run programs with your rights')
  expect(sheet.get('[role="alert"]').text()).toBe('Missing file')
})

it('opens the installed listing for review without approving or reading the plugin list again', async () => {
  const item = create(DiscoverItemSchema, { pluginId: 'test' })
  const row = pluginRow(false)
  store.installListing.mockResolvedValueOnce(row)
  const sheet = mountDetail({ kind: 'discover', item })
  await sheet.findAll('button').find(button => button.text() === 'Install')!.trigger('click')
  await flushPromises()
  expect(store.installListing).toHaveBeenCalledExactlyOnceWith(item, '/project')
  expect(sheet.emitted('target')).toEqual([[{ kind: 'plugin', row }]])
  expect(sheet.emitted('changed')).toHaveLength(1)
  expect(store.setPluginApproval).not.toHaveBeenCalled()
  expect(store.listPlugins).not.toHaveBeenCalled()
})

it.each([
  { label: 'Approve on this device', approved: true, hash: 'viewed' },
  { label: 'Take back approval', approved: false, hash: '' }
])('applies "$label" to the inspected plugin and retains catalog metadata', async ({ label, approved, hash }) => {
  const row = pluginRow(!approved)
  const plugin = { ...row.plugin, approved }
  store.listPlugins.mockResolvedValue({ plugins: [plugin] })
  const sheet = mountDetail({ kind: 'plugin', row })
  await sheet.findAll('button').find(button => button.text() === label)!.trigger('click')
  await flushPromises()
  expect(store.setPluginApproval).toHaveBeenCalledWith({ id: 'test', approved, contentHash: hash })
  expect(store.listPlugins).toHaveBeenCalledWith('/project')
  expect(sheet.emitted('target')).toEqual([[{ kind: 'plugin', row: { ...row, plugin } }]])
  expect(sheet.emitted('changed')).toHaveLength(1)
})

it('adds a suggested marketplace through the same command on the row and its menu', async () => {
  const act = vi.fn(async (action: () => Promise<unknown>) => action())
  store.addPluginMarketplace.mockResolvedValue({ name: 'server-name' })
  const list = mount(YoursPlugins, {
    props: { cwd: '/project', act, marketplaces: [], suggested: { acme: 'owner/catalog' }, groups: [] },
    global: {
      mocks: { tt },
      stubs: {
        ExtensionsGroup: { template: '<div><slot /></div>' },
        ExtensionsRow: {
          props: ['items', 'name'],
          template: `<button @click="$emit('open')">{{ name }}</button><button @click="items[0].run">{{ items[0].label }}</button>`
        }
      }
    }
  })
  const buttons = list.findAll('button')
  expect(buttons.map(button => button.text())).toEqual(['acme', 'Add'])
  for (const button of buttons) {
    await button.trigger('click')
    expect(act).toHaveBeenLastCalledWith(expect.any(Function), 'Added acme. Nothing was installed.')
  }
  expect(store.addPluginMarketplace.mock.calls).toEqual([[{ source: 'owner/catalog' }], [{ source: 'owner/catalog' }]])
})

it('returns the reapproval reminder to the catalog without reloading a detail sheet', async () => {
  const act = vi.fn(async (action: () => Promise<unknown>) => action())
  const row = pluginRow(true)
  store.updatePlugin.mockResolvedValue({ changed: true, plugin: { ...row.plugin, version: '2' }, note: 'Updated' })
  const list = mount(YoursPlugins, {
    props: {
      cwd: '/project', act, marketplaces: [], suggested: {},
      groups: [{ key: 'local', title: 'Local', plugins: [row] }]
    },
    global: {
      mocks: { tt },
      stubs: {
        ExtensionsGroup: { template: '<div><slot /></div>' },
        ExtensionsRow: {
          props: ['items'],
          template: '<div><template v-for="item in items"><button v-if="item" @click="item.run">{{ item.label }}</button></template></div>'
        }
      }
    }
  })
  await list.findAll('button').find(button => button.text() === 'Update')!.trigger('click')
  await expect(act.mock.results[0]!.value).resolves.toBe('test is now 2. Read what it holds and approve it again.')
  expect(store.updatePlugin).toHaveBeenCalledWith('test', '/project')
  expect(store.listPlugins).not.toHaveBeenCalled()
})

it('keeps the update result visible after refreshing the plugin', async () => {
  const row = pluginRow(true)
  store.updatePlugin.mockResolvedValue({ note: 'Already up to date' })
  store.listPlugins.mockResolvedValue({ plugins: [row.plugin] })
  const sheet = mountDetail({ kind: 'plugin', row })
  await sheet.findAll('button').find(button => button.text() === 'Update')!.trigger('click')
  await flushPromises()
  expect(store.updatePlugin).toHaveBeenCalledWith('test', '/project')
  expect(sheet.text()).toContain('Already up to date')
})

it('keeps skill files and instructions scoped to the latest selected command', async () => {
  const first = Promise.withResolvers<GetSkillDetailResponse>()
  store.getSkillDetail.mockReturnValueOnce(first.promise).mockResolvedValueOnce(create(GetSkillDetailResponseSchema, {
    files: ['current.md'], body: 'Current instructions'
  }))
  const skill = (name: string): DetailTarget => ({
    kind: 'skill',
    row: create(ExtensionSkillSchema, { command: { name, path: name + '/SKILL.md' } })
  })
  const sheet = mountDetail(skill('first'))
  expect(store.getSkillDetail).toHaveBeenCalledWith({ name: 'first', path: 'first/SKILL.md', cwd: '/project' })
  await sheet.setProps({ target: skill('next') })
  await flushPromises()
  first.resolve(create(GetSkillDetailResponseSchema, { files: ['old.md'], body: 'Old instructions' }))
  await flushPromises()
  expect(sheet.text()).toContain('current.md')
  expect(sheet.text()).toContain('Current instructions')
  expect(sheet.text()).not.toContain('old.md')
  connection.version = 0
  await nextTick()
  expect(sheet.text()).not.toContain('Current instructions')
  expect(store.getSkillDetail).toHaveBeenCalledTimes(2)
})

it('reveals the selected skill installation only when a folder is known', async () => {
  vi.mocked(isDesktop).mockReturnValue(true)
  const skill = (folder: string): DetailTarget => ({ kind: 'skill', row: create(ExtensionSkillSchema, { folder }) })
  const sheet = mountDetail(skill('/skills/one'))
  await sheet.findAll('button').find(button => button.text() === 'Show in folder')!.trigger('click')
  expect(revealInFolder).toHaveBeenCalledWith('/skills/one')
  await sheet.setProps({ target: skill('') })
  expect(sheet.text()).not.toContain('Show in folder')
})

it('removes only the selected skill source after confirmation, closing only on success', async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
  vi.stubGlobal('confirm', confirm)
  const run = vi.fn((action: () => Promise<void>) => action())
  const close = vi.fn()
  const removal = useExtensionRemoval(run, close)
  const local = create(ExtensionSkillSchema, { canRemove: true, command: { name: 'one', path: 'one/SKILL.md' } })
  await removal.skill(local, '/project')
  expect(run).not.toHaveBeenCalled()
  store.removeSkill.mockRejectedValueOnce(new Error('denied'))
  await expect(removal.skill(local, '/project')).rejects.toThrow('denied')
  expect(store.removeSkill).toHaveBeenCalledWith({ name: 'one', path: 'one/SKILL.md', cwd: '/project' })
  expect(close).not.toHaveBeenCalled()

  const external = create(ExtensionSkillSchema, { ...local, external: { name: 'stored' } })
  await removal.skill(external, '/project')
  expect(store.removeExternalSkill).toHaveBeenCalledWith({ name: 'stored' })
  expect(store.removeSkill).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})

it('removes a marketplace through the catalog runner and leaves refresh to the caller', async () => {
  const confirm = vi.fn().mockReturnValue(true)
  vi.stubGlobal('confirm', confirm)
  const run = vi.fn((action: () => Promise<void>) => action())
  await useExtensionRemoval(run).marketplace(create(ExtensionMarketplaceSchema, { name: 'acme' }))
  expect(confirm).toHaveBeenCalledWith('Remove the marketplace acme and the plugins installed from it?')
  expect(store.removePluginMarketplace).toHaveBeenCalledWith({ name: 'acme' })
  expect(run).toHaveBeenCalledOnce()
  expect(store.listPlugins).not.toHaveBeenCalled()
})

it('keeps confirmed skill changes in the current sheet without mutating the catalog or inspecting it again', async () => {
  const row = create(ExtensionSkillSchema, {
    command: { name: 'one', path: 'one/SKILL.md', switchable: true, enabled: true },
    external: { name: 'one', contentHash: 'shown' }
  })
  const sheet = mountDetail({ kind: 'skill', row })
  const click = async (label: string) => {
    await sheet.findAll('button').find(button => button.text() === label)!.trigger('click')
    await flushPromises()
  }

  await click('Turn off')
  expect(store.setSkillEnabled).toHaveBeenCalledWith('one', false)
  expect(sheet.text()).toContain('Turn on')
  expect(row.command?.enabled).toBe(true)
  await click('Approve on this device')
  expect(store.setExternalSkillApproval).toHaveBeenCalledWith({ name: 'one', approved: true, contentHash: 'shown' })
  expect(sheet.text()).toContain('Take back approval')
  expect(row.external?.approved).toBe(false)
  await click('Take back approval')
  expect(store.setExternalSkillApproval).toHaveBeenLastCalledWith({ name: 'one', approved: false, contentHash: '' })
  expect(store.getSkillDetail).toHaveBeenCalledOnce()
  expect(sheet.emitted('changed')).toHaveLength(3)
})

it('does not apply a pending approval or its notice to a newly selected skill', async () => {
  const delayed = Promise.withResolvers<undefined>()
  store.setExternalSkillApproval.mockReturnValueOnce(delayed.promise)
  const skill = (name: string): DetailTarget => ({
    kind: 'skill', row: create(ExtensionSkillSchema, { external: { name, contentHash: name } })
  })
  const sheet = mountDetail(skill('first'))
  await sheet.findAll('button').find(button => button.text() === 'Approve on this device')!.trigger('click')
  await sheet.setProps({ target: skill('second') })
  delayed.resolve(undefined)
  await flushPromises()
  expect(sheet.text()).toContain('Approve on this device')
  expect(sheet.text()).not.toContain('Approved on this device.')
})

it('keeps the replacement device selected when an earlier skill install finishes', async () => {
  const delayed = Promise.withResolvers<unknown>()
  store.getExternalSkill.mockResolvedValue(create(GetExternalSkillResponseSchema, { hash: 'shown' }))
  store.installExternalSkill.mockReturnValueOnce(delayed.promise)
  const sheet = mountDetail(listing())
  await flushPromises()
  await sheet.get('button').trigger('click')
  connection.version++
  await nextTick()
  delayed.resolve({ skill: create(InstalledExternalSkillSchema, { name: 'previous' }) })
  await flushPromises()
  expect(sheet.emitted('target')).toBeUndefined()
  expect(sheet.text()).not.toContain('Stored. It')
  expect(sheet.emitted('changed')).toHaveLength(1)
})

it('does not refresh the new project or select a plugin after a pending approval changes scope', async () => {
  const delayed = Promise.withResolvers<undefined>()
  store.setPluginApproval.mockReturnValueOnce(delayed.promise)
  const row = pluginRow(false)
  store.listPlugins.mockResolvedValue({ plugins: [row.plugin] })
  const sheet = mountDetail({ kind: 'plugin', row })
  await sheet.findAll('button').find(button => button.text() === 'Approve on this device')!.trigger('click')
  await sheet.setProps({ cwd: '/other' })
  delayed.resolve(undefined)
  await flushPromises()
  expect(store.listPlugins).not.toHaveBeenCalled()
  expect(sheet.emitted('target')).toBeUndefined()
  expect(sheet.emitted('changed')).toHaveLength(1)
})

it('keeps the current listing open when an older plugin install finishes', async () => {
  const delayed = Promise.withResolvers<ExtensionPluginVM>()
  store.installListing.mockReturnValueOnce(delayed.promise)
  const sheet = mountDetail({ kind: 'discover', item: create(DiscoverItemSchema, { pluginId: 'test' }) })
  await sheet.findAll('button').find(button => button.text() === 'Install')!.trigger('click')
  await sheet.setProps({ target: listing() })
  delayed.resolve(pluginRow(false))
  await flushPromises()
  expect(toast).toHaveBeenCalledWith({ title: 'Installed test', color: 'success' })
  expect(sheet.emitted('target')).toBeUndefined()
  expect(sheet.emitted('changed')).toHaveLength(1)
})

it('applies the same managed plugin restrictions in menus and sheets while keeping approval in the sheet', async () => {
  const plugins = usePluginActions(() => '/project', vi.fn())
  const row = pluginRow(false)
  row.plugin.enabled = true
  row.plugin.managed = true
  const menu = plugins.forPlugin(row)
  expect(menu.map(item => item.key)).toEqual(['toggle', 'update', 'pin'])
  expect(menu[0]?.disabled).toBe(true)

  const sheet = mountDetail({ kind: 'plugin', row })
  const buttons = sheet.get('footer').findAll('button')
  expect(buttons[0]?.text()).toBe('Approve on this device')
  expect(buttons[1]?.element.disabled).toBe(true)
  expect(sheet.get('footer').text()).not.toContain('Remove')

  const available = pluginRow(false)
  available.plugin.status = 'not_installed'
  await sheet.setProps({ target: { kind: 'plugin', row: available } })
  expect(plugins.forPlugin(available).map(item => item.label)).toEqual(['Install'])
  expect(sheet.get('footer').text()).toBe('Install')
})

it('shares skill navigation and removability while reserving separators for menus', async () => {
  const skills = useSkillActions(vi.fn())
  const openPlugin = vi.fn()
  const row = create(ExtensionSkillSchema, {
    pluginId: 'example', canRemove: true, blockedByPolicy: true,
    command: { name: 'one', switchable: true }
  })
  const items = extensionCommands.menu(vi.fn(), skills.forSkill(row, () => '/project', openPlugin))
  expect(items.map(item => item?.label)).toEqual(['Open', 'Open its plugin', undefined, 'Remove'])
  items[1]!.run()
  expect(openPlugin).toHaveBeenCalledExactlyOnceWith('example')
  const sheet = mountDetail({ kind: 'skill', row })
  const buttons = sheet.get('footer').findAll('button')
  expect(buttons.map(item => item.text())).toEqual(['Open its plugin', 'Remove'])
  await buttons[0]!.trigger('click')
  expect(sheet.emitted('open-plugin')).toEqual([['example']])
})

it('keeps a builtin marketplace update disabled in the menu and absent in the sheet', () => {
  const market = create(ExtensionMarketplaceSchema, { name: 'builtin', builtin: true })
  const plugins = usePluginActions(() => '/project', vi.fn())
  expect(plugins.forMarketplace(market)).toEqual([expect.objectContaining({ key: 'update', disabled: true })])
  const sheet = mountDetail({ kind: 'marketplace', market })
  expect(sheet.find('footer').exists()).toBe(false)
})

it('reports completion without reopening the plugin when navigation happens during refresh', async () => {
  const row = pluginRow(true)
  const delayed = Promise.withResolvers<{ plugins: typeof row.plugin[] }>()
  store.updatePlugin.mockResolvedValueOnce({ note: 'Updated' })
  store.listPlugins.mockReturnValueOnce(delayed.promise)
  const sheet = mountDetail({ kind: 'plugin', row })
  await sheet.findAll('button').find(button => button.text() === 'Update')!.trigger('click')
  await flushPromises()
  await sheet.setProps({ target: listing() })
  delayed.resolve({ plugins: [row.plugin] })
  await flushPromises()
  expect(sheet.emitted('target')).toBeUndefined()
  expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Plugin updated: test', color: 'success' })
})

it('closes a missing plugin after refresh and names it in the notification', async () => {
  const row = pluginRow(true)
  store.updatePlugin.mockResolvedValue({ note: 'Updated' })
  store.listPlugins.mockResolvedValue({ plugins: [] })
  const sheet = mountDetail({ kind: 'plugin', row })
  await sheet.findAll('button').find(button => button.text() === 'Update')!.trigger('click')
  await flushPromises()
  expect(sheet.emitted('close')).toHaveLength(1)
  expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Plugin removed: test', color: 'info' })
})

it('hides removal for a skill without a command or installation', () => {
  const sheet = mountDetail({ kind: 'skill', row: create(ExtensionSkillSchema, { canRemove: true }) })
  expect(sheet.text()).not.toContain('Remove')
})

it.each(['broken', 'changed_on_disk'] as const)('marks a %s installation as an error in the detail header', (status) => {
  const row = pluginRow(true)
  row.plugin.status = status
  const sheet = mountDetail({ kind: 'plugin', row })
  expect(sheet.find('header .text-bad').exists()).toBe(true)
})
