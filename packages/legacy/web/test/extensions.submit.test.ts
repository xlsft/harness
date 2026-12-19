// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, effectScope, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useConnectorServer } from '~/composables/extensions/useConnectorServer'
import ConnectorTable from '~/components/extensions/ConnectorTable.vue'
import McpServer from '~/components/extensions/McpServer.vue'
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import { ExtensionConnectorSchema } from '~/gen/harness/agent/v1/extensions_pb'
import ExtensionsAdd from '~/components/extensions/Add.vue'
import ExtensionsMcpForm from '~/components/extensions/McpForm.vue'
import { tt } from '~~/modules/locales/runtime'
import { create } from '@bufbuild/protobuf'
import { McpServerEntrySchema } from '~/gen/harness/agent/v1/mcp_pb'
import UiField from '../modules/ui/components/form/field/Field.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'

vi.mock('~/stores/extensions.store', () => ({ useExtensionsStore: () => ({}) }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))

afterEach(() => vi.unstubAllGlobals())

function setup(store: object) {
  for (const [name, value] of Object.entries({ tt, computed, ref, watch, useExtensionsStore: () => store })) {
    vi.stubGlobal(name, value)
  }
  return {
    mocks: { tt },
    components: { UiInput, UiField },
    stubs: {
      ExtensionsSheet: { template: '<div><slot /></div>' },
      ExtensionsMcpForm: true,
      UiButton: true, UiIcon: true, UiToggle: true, UiSelect: true,
      UiNotice: { template: '<div role="alert"><slot /></div>' }
    }
  }
}

it('validates the plugin source and allows another installation attempt only after failure', async () => {
  const request = Promise.withResolvers<never>()
  const installPlugin = vi.fn().mockReturnValueOnce(request.promise).mockResolvedValueOnce({ id: 'example' })
  const wrapper = mount(ExtensionsAdd, {
    props: { mode: 'install', cwd: '/project', folders: [], trusted: false, option: null, canManageOrg: false },
    global: setup({ installPlugin })
  })
  const form = wrapper.get('form')
  await form.trigger('submit')
  expect(installPlugin).not.toHaveBeenCalled()
  await wrapper.get('input').setValue(' owner/repo ')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(installPlugin).toHaveBeenCalledExactlyOnceWith('owner/repo', '/project')
  request.reject(new Error('[unavailable] Offline'))
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Offline')
  await form.trigger('submit')
  await flushPromises()
  expect(installPlugin).toHaveBeenCalledTimes(2)
  expect(wrapper.emitted('done')).toHaveLength(1)
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  wrapper.unmount()
})

it('creates one connector when two submit events arrive before the server responds', async () => {
  const request = Promise.withResolvers<undefined>()
  const createServer = vi.fn(() => request.promise)
  const wrapper = mount(ExtensionsMcpForm, {
    props: { entry: null, canManageOrg: false },
    global: setup({ createServer })
  })
  await wrapper.get('input').setValue('Files')
  await wrapper.get('input[placeholder=npx]').setValue('files-server')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(createServer).toHaveBeenCalledOnce()
  request.resolve(undefined)
  await flushPromises()
  expect(wrapper.emitted('saved')).toHaveLength(1)
  wrapper.unmount()
})

it('does not carry secret inputs, errors or locks into a replacement connector', async () => {
  const pending = Promise.withResolvers<never>()
  const saveServer = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined)
  const entry = (id: string) => create(McpServerEntrySchema, { server: { id, name: id, version: 3n } })
  const first = entry('first')
  const wrapper = mount(ExtensionsMcpForm, { props: { entry: first, canManageOrg: false }, global: setup({ saveServer }) })
  try {
    const secrets = wrapper.get<HTMLTextAreaElement>('textarea[autocomplete=off]')
    await secrets.setValue('TOKEN=example')
    await wrapper.get('form').trigger('submit')
    expect(saveServer).toHaveBeenCalledWith(first.server, expect.objectContaining({ id: 'first' }), { set: { TOKEN: 'example' }, remove: [] })
    await wrapper.setProps({ entry: entry('next') })
    expect(secrets.element.value).toBe('')
    await wrapper.get('form').trigger('submit')
    pending.reject(new Error('obsolete'))
    await flushPromises()
    expect(wrapper.emitted('saved')).toHaveLength(1)
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
    expect(saveServer).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'next' }), expect.anything(), { set: {}, remove: [] })
  } finally {
    wrapper.unmount()
  }
})

it('scopes pending permission requests to their connector and working folder', async () => {
  const pending = Promise.withResolvers<undefined>()
  const setServerApproval = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined)
  setup({ setServerApproval })
  const changed = vi.fn()
  const failed = vi.fn()
  const scope = effectScope()
  const props = reactive({ entry: create(McpServerEntrySchema, { server: { id: 'selected' } }), folder: '/one' })
  try {
    const panel = scope.run(() => useConnectorServer(props, changed, failed))!
    const first = panel.actions.approve(true)
    await panel.actions.approve(true)
    expect(setServerApproval).toHaveBeenCalledExactlyOnceWith('selected', '/one', true)
    props.folder = '/two'
    expect(panel.busy.value).toBe(false)
    await panel.actions.approve(false)
    expect(setServerApproval).toHaveBeenLastCalledWith('selected', '/two', false)
    pending.resolve(undefined)
    await first
    expect(changed).toHaveBeenCalledOnce()
    expect(failed).not.toHaveBeenCalled()
  } finally {
    scope.stop()
  }
})

it.each(['table', 'details'])('requires the connector name before removal from %s', async (source) => {
  const deleteMcpServer = vi.fn()
  const base = setup({ deleteMcpServer })
  const global = {
    ...base,
    components: { ...base.components, SettingsProviderRemove },
    stubs: {
      ...base.stubs,
      UiButton: { template: '<button><slot /></button>' },
      UiModal: { template: '<div><slot /></div>' },
      UiIconButton: true,
      PageRowMenu: { props: ['items'], template: '<button @click="items.at(-1).run()">Remove</button>' }
    }
  }
  const row = create(ExtensionConnectorSchema, { id: 'one', entry: { canRemove: true, server: { id: 'server', name: 'Demo' } } })
  const wrapper = source === 'table'
    ? mount(ConnectorTable, { global, props: { rows: [row], cwd: '', act: async (action) => {
        await action()
        return true
      } } })
    : mount(McpServer, { global, props: { entry: row.entry!, folder: '', inspecting: false } })
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Remove')
  const input = wrapper.get('[aria-label="Confirm name"]')
  await input.setValue('wrong')
  await click('Confirm')
  expect(deleteMcpServer).not.toHaveBeenCalled()
  await input.setValue('Demo')
  await click('Confirm')
  expect(deleteMcpServer).toHaveBeenCalledExactlyOnceWith({ serverId: 'server' })
  wrapper.unmount()
})
