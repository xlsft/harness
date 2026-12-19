// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsPolicyEntries from '~/components/settings/policy/Entries.vue'
import SettingsPolicyNotice from '~/components/settings/policy/Notice.vue'
import Frame from '~/components/settings/policy/Frame.vue'
import { emptyManagedPolicy, type ManagedPolicy, type ManagedPolicyState } from '~/lib/enterprise/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiSettingsSelect from '../../modules/ui/components/layout/settings-select/SettingsSelect.vue'
import UiSettingsRow from '~~/modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiSettingsSection from '~~/modules/ui/components/layout/settings-section/SettingsSection.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function setup(writable = true, initialError?: Error) {
  const policy = {
    ...emptyManagedPolicy(),
    restrictProviders: true, allowedProviders: ['existing'],
    restrictMcpServers: true, allowedMcpServers: ['one'],
    blockedPlugins: ['preserved'], cloudMaxSessionsPerUser: 4
  }
  const state = { policy, updatedAt: '', providers: [{ id: 'new', label: 'New' }], mcpServers: [{ id: 'two', label: 'Two' }] }
  const save = vi.fn(async (draft: ManagedPolicy): Promise<ManagedPolicyState> => ({ ...state, policy: draft }))
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('computed', computed)
  const read = vi.fn(async () => state)
  if (initialError) read.mockRejectedValueOnce(initialError)
  vi.stubGlobal('useAccess', () => ({ can: (key: string) => writable || key === 'policy.read' }))
  vi.stubGlobal('useEnterpriseStore', () => ({ getManagedPolicy: read, setManagedPolicy: save }))
  vi.stubGlobal('usePreferencesStore', () => ({}))
  const wrapper = mount(Frame, {
    global: {
      components: { UiSettingsSelect, UiSettingsSection, UiSettingsRow, UiField, UiTextarea, UiInput, UiButton, UiSettingsToggle, UiNotice, SettingsPolicyEntries },
      stubs: { SettingsLoader: true, SettingsPolicyNotice: true, UiIcon: true, UiSelect: true, UiIconButton: true },
      mocks: { tt }
    }
  })
  await flushPromises()
  return { wrapper, save, policy, read }
}

it('normalizes one policy snapshot while preserving the draft through a refused save', async () => {
  const { wrapper, save, policy } = await setup()
  const pending = Promise.withResolvers<ManagedPolicyState>()
  save.mockReturnValueOnce(pending.promise)
  const providers = wrapper.get('textarea[aria-label="Allowed providers"]')
  await providers.setValue(' existing \n\nexisting ')
  for (const button of wrapper.findAllComponents(SettingsPolicyEntries).flatMap(entry => entry.findAll('button[aria-label^="Add "]'))) {
    await button.trigger('click')
    await button.trigger('click')
  }
  await wrapper.get('input[aria-label="Per user"]').setValue('')
  await wrapper.get('input[placeholder="0.2.0"]').setValue(' 0.3.2 ')
  await wrapper.get('button[aria-label="Turn off external skill search"]').trigger('click')
  await wrapper.get('textarea[aria-label="Blocked skills"]').setValue(' foo \nfoo\nbar')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(save).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith({
    ...policy, allowedProviders: ['existing', 'new'], allowedMcpServers: ['one', 'two'],
    blockedSkills: ['foo', 'bar'], cloudMaxSessionsPerUser: 0, minClientVersion: '0.3.2', externalSkillSearchDisabled: true
  })
  expect(policy.allowedProviders).toEqual(['existing'])
  expect(wrapper.get('[type="submit"]').attributes('disabled')).toBeDefined()
  pending.reject(new Error('[invalid_argument] Try again'))
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('Try again')
  expect((providers.element as HTMLTextAreaElement).value).toBe('existing\nnew')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenCalledTimes(2)
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect(wrapper.get('[role="status"]').text()).toContain('Saved')
})

it('keeps later edits while applying the server response to untouched fields', async () => {
  const { wrapper, save } = await setup()
  const pending = Promise.withResolvers<ManagedPolicyState>()
  save.mockReturnValueOnce(pending.promise)
  const providers = wrapper.get('textarea[aria-label="Allowed providers"]')
  const limit = wrapper.get('input[aria-label="Per user"]')
  const toggle = wrapper.get('[aria-label="Only allowed MCP servers"]')
  await providers.setValue('first')
  await wrapper.get('form').trigger('submit')
  await providers.setValue(' second ')
  await toggle.trigger('click')
  const submitted = save.mock.calls[0]![0]
  expect(submitted.allowedProviders).toEqual(['first'])
  pending.resolve({
    policy: { ...submitted, cloudMaxSessionsPerUser: 7 },
    updatedAt: '', providers: [{ id: 'added', label: 'Added' }], mcpServers: []
  })
  await flushPromises()
  expect((providers.element as HTMLTextAreaElement).value).toBe(' second ')
  expect(toggle.attributes('aria-checked')).toBe('false')
  expect((limit.element as HTMLInputElement).value).toBe('7')
  expect(wrapper.get('[aria-label="Add Added"]').text()).toBe('Added')
  expect(wrapper.find('[role="status"]').exists()).toBe(false)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenLastCalledWith({
    ...submitted, allowedProviders: ['second'], restrictMcpServers: false, cloudMaxSessionsPerUser: 7
  })
  expect((providers.element as HTMLTextAreaElement).value).toBe('second')
  expect(wrapper.get('[role="status"]').text()).toContain('Saved')
  await providers.setValue('third')
  expect(wrapper.find('[role="status"]').exists()).toBe(false)
})

it('retains allowed entries while their restriction is off and saves both fields independently', async () => {
  const { wrapper, save } = await setup()
  const toggle = wrapper.get('[aria-label="Only allowed providers"]')
  const field = 'textarea[aria-label="Allowed providers"]'
  await wrapper.get(field).setValue('custom')
  await toggle.trigger('click')
  expect(wrapper.find(field).exists()).toBe(false)
  expect(wrapper.find('[aria-label="Add New"]').exists()).toBe(false)
  await toggle.trigger('click')
  expect((wrapper.get(field).element as HTMLTextAreaElement).value).toBe('custom')
  await toggle.trigger('click')
  await wrapper.get('form').trigger('submit')
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ restrictProviders: false, allowedProviders: ['custom'] }))
})

it('keeps policy fields read-only for auditors, including implicit submits', async () => {
  const { wrapper, save } = await setup(false)
  expect(wrapper.find('[type="submit"]').exists()).toBe(false)
  expect(wrapper.find('textarea:enabled').exists()).toBe(false)
  expect(wrapper.find('[role="switch"]:enabled').exists()).toBe(false)
  expect(wrapper.get('[aria-label="Only allowed MCP servers"]').attributes('aria-checked')).toBe('true')
  await wrapper.get('form').trigger('submit')
  expect(save).not.toHaveBeenCalled()
})

it('displays the effective policy already loaded by Settings without another preferences read', async () => {
  const read = vi.fn()
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('usePreferencesStore', () => ({ read }))
  vi.stubGlobal('useEnterpriseStore', () => ({}))
  vi.stubGlobal('useAccess', () => ({ load: vi.fn(), can: () => false }))
  const managed = {
    ...emptyManagedPolicy(), active: true, deferBuiltinTools: undefined, disabledModes: [], localModelsDisabled: false,
    denyRules: ['Write'], askRules: ['Read'], allowRules: ['List'], restrictProviders: true, restrictMcpServers: true,
    restrictSkills: true, blockedSkills: ['build'], externalSkillSearchDisabled: true,
    pluginUiDisabled: true, pluginUiNetworkDisabled: true, maxClientVersion: '0.9.0', releaseChannel: 'prerelease'
  }
  const wrapper = mount(Frame, {
    props: { managed },
    global: {
      mocks: { tt }, components: { SettingsPolicyNotice, UiSettingsSelect, UiSettingsSection, UiNotice },
      stubs: { UiField: true, UiInput: true, UiSettingsRow: true, UiSettingsToggle: true, UiSettingsSelect: true, UiSelect: true, UiButton: true, SettingsPolicyEntries: true }
    }
  })
  await flushPromises()
  const rows = () => wrapper.findAll('dt').map(term => [term.text(), term.element.nextElementSibling?.textContent?.trim()])
  expect(rows()).toEqual([
    ['Denied', 'Write'], ['Always asks', 'Read'], ['Allowed', 'List'],
    ['Providers', 'none'], ['Skills', 'Only none. Blocked: build. External skill search is off.'],
    ['Plugin panes', 'Off.'], ['MCP servers', 'none'], ['Client versions', 'Up to 0.9.0'], ['Release channel', 'Prerelease']
  ])
  await wrapper.setProps({ managed: { ...managed, deferBuiltinTools: false, minClientVersion: '0.2.0' } })
  expect(rows().slice(-3)).toEqual([['Rarely used tools', 'Always loaded.'], ['Client versions', '0.2.0 to 0.9.0'], ['Release channel', 'Prerelease']])
  await wrapper.setProps({ managed: { ...managed, active: false } })
  expect(rows()).toEqual([])
  expect(wrapper.text()).toContain('Your administrator has set nothing here.')
  expect(read).not.toHaveBeenCalled()
})

it('retries a failed policy read without submitting an empty policy', async () => {
  const { wrapper, save, read } = await setup(true, new Error('[unavailable] Offline'))
  const alert = wrapper.get('[role="alert"]')
  expect(alert.text()).toContain('Offline')
  expect(wrapper.find('form').exists()).toBe(false)
  await alert.get('button').trigger('click')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(save).not.toHaveBeenCalled()
  expect(wrapper.get<HTMLTextAreaElement>('[aria-label="Allowed providers"]').element.value).toBe('existing')
})

it('round trips forced and inherited tool deferral with the other rule fields', async () => {
  const { wrapper, save, policy } = await setup()
  await wrapper.get('[aria-label="Deny"]').setValue(' Read \n Read ')
  const defer = wrapper.findAllComponents(UiSettingsSelect)[0]!
  for (const [choice, expected] of [['off', false], ['on', true], ['', null]] as const) {
    defer.vm.$emit('update:modelValue', choice)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(save).toHaveBeenLastCalledWith({ ...policy, denyRules: ['Read'], deferBuiltinTools: expected })
    expect(defer.props('modelValue')).toBe(choice)
  }
})

it('round trips each plugin list through the matching policy field', async () => {
  const { wrapper, save, policy } = await setup()
  const fields = [
    ['Blocked plugin sources', 'blockedPluginSources', 'owner/*'],
    ['Distributed marketplaces', 'distributedMarketplaces', 'market=owner/source'],
    ['Distributed plugins', 'distributedPlugins', 'audit@market'],
    ['Blocked plugins', 'blockedPlugins', 'other@market']
  ] as const
  for (const [label, , value] of fields) {
    await wrapper.get(`textarea[aria-label="${label}"]`).setValue(` ${value} \n${value}`)
  }
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenCalledExactlyOnceWith({
    ...policy, ...Object.fromEntries(fields.map(([, key, value]) => [key, [value]]))
  })
  for (const [label, , value] of fields) {
    expect(wrapper.get<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`).element.value).toBe(value)
  }
})

it('keeps organization switches in their original sections and submits each independent choice', async () => {
  const { wrapper, policy, save } = await setup()
  expect(wrapper.findAll('form h3').map(heading => heading.text())).toEqual([
    'Permission rules', 'Sandbox', 'Providers', 'Always-on machines', 'Cloud sessions',
    'MCP servers', 'Tool definitions', 'Client versions'
  ])
  const switches = [
    ['Only the organization\'s permission rules', 'managedRulesOnly'],
    ['Require the sandbox', 'sandboxRequired'],
    ['Refuse running outside the sandbox', 'sandboxOutsideRefused'],
    ['No personal providers', 'personalProvidersDisabled'],
    ['Only machines an admin added', 'personalHostsDisabled'],
    ['No cloud sessions', 'cloudDisabled'],
    ['Allow skipping permission checks in the cloud', 'cloudBypassPermissionsAllowed'],
    ['Turn off external skill search', 'externalSkillSearchDisabled'],
    ['Turn off plugin panes', 'pluginUiDisabled'],
    ['Turn off remote starts', 'remoteStartsDisabled'],
    ['Turn off chat apps', 'chatAppsDisabled'],
    ['Turn off personal chat bots', 'personalChatBotsDisabled'],
    ['Keep plugin panes offline', 'pluginUiNetworkDisabled']
  ] as const
  const expected = { ...policy }
  for (const [label, key] of switches) {
    await wrapper.get(`button[aria-label="${label}"]`).trigger('click')
    expected[key] = true
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(save).toHaveBeenLastCalledWith(expected)
  }
})

it('rounds and clamps the separate cloud limits and displays the accepted values', async () => {
  const { wrapper, policy, save } = await setup()
  const user = wrapper.get<HTMLInputElement>('input[aria-label="Per user"]')
  const group = wrapper.get<HTMLInputElement>('input[aria-label="Per group"]')
  await user.setValue('-1')
  await group.setValue('5.7')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenCalledExactlyOnceWith({ ...policy, cloudMaxSessionsPerUser: 0, cloudMaxSessionsPerGroup: 6 })
  expect(user.element.value).toBe('0')
  expect(group.element.value).toBe('6')
})
