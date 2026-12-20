// @vitest-environment happy-dom
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import { ProviderType, RevokeUserAuthResponseSchema, GetUserAuthStatusResponse_State as State } from '~/gen/harness/vcs/v1/vcs_pb'
import { createPinia } from 'pinia'
import { create } from '@bufbuild/protobuf'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsConnectionsRow from '~/components/settings/connections/Row.vue'
import SettingsConnectionsForm from '~/components/settings/connections/Form.vue'
import SettingsConnectionsGitLab from '~/components/settings/connections/GitLab.vue'
import { useVcsStore } from '~/stores/vcs.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'
import CodeHosts from '~/components/settings/connections/CodeHosts.vue'
import SettingsConnectionsGroup from '~/components/settings/connections/Group.vue'
import Catalog from '~/components/settings/connections/Catalog.vue'
import SettingsConnectionsSignIn from '~/components/settings/connections/SignIn.vue'
import UiSettingsSection from '~~/modules/ui/components/layout/settings-section/SettingsSection.vue'
import SettingsProviderForm from '~/components/settings/provider/Form.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import SettingsProviderPreset from '~/components/settings/provider/Preset.vue'
import { KnowledgeCapabilitiesSchema, KnowledgeConnectionSchema } from '~/gen/harness/library/v1/knowledge_connections_pb'
import { TrackerCapabilitiesSchema, TrackerConnectionSchema } from '~/gen/harness/library/v1/tracker_connections_pb'
import { TrackerAuthMethod, TrackerConnectionScope } from '~/lib/issues/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

const trackers = vi.hoisted(() => vi.fn())
vi.mock('~/stores/trackers.store', () => ({ useTrackersStore: trackers }))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const scope = TrackerConnectionScope.DEVICE
const provider = create(TrackerCapabilitiesSchema, { provider: 'tracker', displayName: 'Tracker', authMethods: [TrackerAuthMethod.TOKEN] })
const tracker = create(TrackerConnectionSchema, {
  id: 'device', name: 'My tracker', provider: provider.provider, scope, enabled: true, auth: TrackerAuthMethod.TOKEN, baseUrl: 'https://example.org'
})

function setup(actions: object) {
  const store = {
    connected: true,
    listConnections: vi.fn(async () => ({
      connections: [tracker, { ...tracker, scope: TrackerConnectionScope.ADMIN, id: 'company' }], providers: [provider]
    })),
    listKnowledgeConnections: vi.fn(async () => ({
      connections: [], companyProviders: [],
      deviceProviders: [create(KnowledgeCapabilitiesSchema, {
        provider: 'docs', displayName: 'Wiki', authMethods: [TrackerAuthMethod.TOKEN], borrowFrom: ['tracker'], queryLanguage: 'CQL'
      })]
    })),
    ...actions
  }
  trackers.mockReturnValue(store)
  for (const [name, value] of Object.entries({
    tt, ref, computed, watch, onBeforeUnmount, onMounted,
    useTrackersStore: trackers,
    useUsersStore: () => ({ isAdmin: async () => false }),
    useVcsChoices: () => computed(() => ({}))
  })) vi.stubGlobal(name, value)
  return {
    mocks: { tt },
    components: { SettingsProviderRemove, SettingsAddButton, SettingsAddDialog, SettingsProviderEntry, SettingsProviderForm, UiField, SettingsConnectionsGitLab, SettingsConnectionsGroup, SettingsConnectionsRow, SettingsConnectionsForm, SettingsConnectionsSignIn, SettingsProviderPreset, UiButton, UiInput, UiSettingsSection },
    stubs: {
      UiIconButton: true,
      UiModal: { template: '<div role="dialog"><slot /></div>' },
      UiMonogram: true, AppExternalLink: true, UiIcon: true, UiToggle: true,
      UiNotice: { template: '<div role="alert"><slot /></div>' },
      UiSelect: {
        props: ['modelValue', 'options'],
        emits: ['update:modelValue'],
        template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
          <option v-for="item in options" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>`
      }
    }
  }
}

it('keeps both code host editors independent and exposes them only to administrators', async () => {
  const global = { ...setup({}), plugins: [createPinia()] }
  vi.stubGlobal('useVcsStore', () => ({
    connected: true, getVcsStatus: async () => ({ clis: [] }), listUserConnections: async () => ({ connections: [] }), listConnections: async () => ({ connections: [] })
  }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  expect(wrapper.find('section[aria-label=Global]').exists()).toBe(false)
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  const admin = mount(CodeHosts, { global })
  await flushPromises()
  const group = admin.get('section[aria-label=Global]')
  const [github, gitlab] = group.findAllComponents(SettingsProviderPreset)
  await github!.get('button').trigger('click')
  await gitlab!.get('button').trigger('click')
  expect(group.findAll('form').map(form => form.attributes('aria-label'))).toEqual(['Register a GitHub App', 'Connect GitLab'])
  await group.get('[aria-label="Organization"]').setValue('team')
  await group.get('[aria-label="Webhook secret"]').setValue('secret')
  await group.get('form').findAll('button').find(button => button.text() === 'Cancel')!.trigger('click')
  expect(github!.props('canConnect')).toBe(true)
  expect(gitlab!.props('canConnect')).toBe(false)
  expect(group.get('form').attributes('aria-label')).toBe('Connect GitLab')
  await github!.get('button').trigger('click')
  expect(group.get<HTMLInputElement>('[aria-label="Organization"]').element.value).toBe('team')
  expect(group.get<HTMLInputElement>('[aria-label="Webhook secret"]').element.value).toBe('secret')
  const form = group.get('form[aria-label="Connect GitLab"]')
  await form.get('[aria-label="Group or project access token"]').setValue('token')
  await form.get('[aria-label="OAuth application secret"]').setValue('oauth')
  await form.findAll('button').find(button => button.text() === 'Cancel')!.trigger('click')
  await gitlab!.get('button').trigger('click')
  for (const label of ['Group or project access token', 'OAuth application secret', 'Webhook secret']) {
    expect(group.get<HTMLInputElement>(`[aria-label="${label}"]`).element.value).toBe('')
  }
})

it('keeps GitLab drafts on failure and clears credentials after saving even when CLI discovery fails', async () => {
  const global = { ...setup({}), plugins: [createPinia()] }
  const cli = Promise.withResolvers<{ clis: never[] }>()
  const clis = vi.fn().mockReturnValueOnce(cli.promise).mockRejectedValueOnce(new Error('[internal] CLI offline'))
  const putGitLab = vi.fn().mockRejectedValueOnce(new Error('[invalid_argument] Check token')).mockResolvedValueOnce({ connection: {} })
  const userConnections = vi.fn(async () => ({ connections: [] }))
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  vi.stubGlobal('useVcsStore', () => ({ connected: true, getVcsStatus: clis, listUserConnections: userConnections, putConnection: putGitLab, listConnections: async () => ({ connections: [] }) }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  const gitlab = wrapper.findAllComponents(SettingsProviderPreset)[1]!
  await gitlab.get('button').trigger('click')
  const form = wrapper.get('form')
  const url = 'https://gitlab.example.org'
  await form.get('[aria-label="GitLab URL"]').setValue(url)
  await form.get('[aria-label="OAuth application secret"]').setValue(' secret ')
  await Promise.all([form.trigger('submit'), form.trigger('submit')])
  expect(putGitLab).toHaveBeenCalledOnce()
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Check token')
  expect(userConnections).toHaveBeenCalledOnce()
  cli.resolve({ clis: [] })
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Check token')
  await form.trigger('submit')
  await flushPromises()
  expect(putGitLab).toHaveBeenLastCalledWith({
    baseUrl: url, type: ProviderType.GITLAB, displayName: '', clientId: undefined, clientSecret: 'secret', webhookSecret: undefined,
    accessToken: undefined, allowPrivateNetwork: false
  })
  expect(userConnections).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[role=alert]').text()).toBe('CLI offline')
  expect(wrapper.find('form').exists()).toBe(false)
  await gitlab.get('button').trigger('click')
  expect(wrapper.get<HTMLInputElement>('[aria-label="GitLab URL"]').element.value).toBe(url)
  expect(wrapper.get<HTMLInputElement>('[aria-label="OAuth application secret"]').element.value).toBe('')
})

it('respects supplied choices and provider defaults without writing them to the draft', async () => {
  const capability = create(TrackerCapabilitiesSchema, {
    optionFields: [
      { key: 'host', label: 'Host', allowedValues: ['fallback'], defaultValue: 'fallback' },
      { key: 'mode', label: 'Mode', allowedValues: ['auto', 'manual'], defaultValue: 'auto' },
      { key: 'required', label: 'Required', required: true, allowedValues: ['fixed'] },
      { key: 'path', label: 'Path', defaultValue: '/default' },
      { key: 'hidden', label: 'Hidden' }
    ]
  })
  const draft = reactive({
    id: 'existing', baseUrl: '', auth: TrackerAuthMethod.TOKEN, login: '', secret: '',
    oauthClientId: '', oauthClientSecret: '', options: { host: 'retired' }
  })
  const wrapper = mount(SettingsConnectionsSignIn, {
    global: setup({}),
    props: { spec: capability, modelValue: draft, choicesFor: { host: [] }, hideOptions: ['hidden'] }
  })
  const host = wrapper.get<HTMLSelectElement>('[aria-label=Host]')
  const mode = wrapper.get<HTMLSelectElement>('[aria-label=Mode]')
  expect(host.findAll('option').map(option => option.text())).toEqual(['None', 'retired'])
  expect(host.element.value).toBe('retired')
  expect(mode.element.value).toBe('auto')
  expect(wrapper.findAll('[aria-label=Required] option')).toHaveLength(1)
  expect(wrapper.get('[aria-label=Path]').attributes('placeholder')).toBe('/default')
  expect(wrapper.find('[aria-label=Hidden]').exists()).toBe(false)
  expect(draft.options).toEqual({ host: 'retired' })
  await mode.setValue('')
  await host.setValue('')
  expect(draft.options).toEqual({ host: '', mode: '' })
  expect(mode.element.value).toBe('')
})

it('isolates tracker drafts, keeps stored secrets and permits a retry after one pending save', async () => {
  const request = Promise.withResolvers<never>()
  const saveConnection = vi.fn().mockReturnValueOnce(request.promise).mockResolvedValueOnce(tracker)
  const testConnection = vi.fn().mockResolvedValue({ ok: true, login: 'alice' })
  const wrapper = mount(Catalog, { props: { variant: 'tracker' }, global: setup({ saveConnection, testConnection }) })
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Change')!.trigger('click')
  const form = wrapper.get('form')
  await form.get('input[aria-label=Name]').setValue(' Renamed ')
  expect(tracker.name).toBe('My tracker')
  await form.findAll('button').find(button => button.text() === 'Test')!.trigger('click')
  await flushPromises()
  expect(testConnection).toHaveBeenCalledWith(scope, { id: 'device' })
  expect(form.get('[role=status]').text()).toContain('alice')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(saveConnection).toHaveBeenCalledExactlyOnceWith(scope, expect.objectContaining({
    name: 'Renamed', id: 'device', secret: undefined, oauthClientSecret: undefined
  }))
  expect(saveConnection.mock.calls[0]![1]).not.toHaveProperty('borrowConnectionId')
  request.reject(new Error('[unavailable] Offline'))
  await flushPromises()
  expect(form.get('[role=alert]').text()).toBe('Offline')
  await form.trigger('submit')
  await flushPromises()
  expect(saveConnection).toHaveBeenCalledTimes(2)
  expect(wrapper.find('form').exists()).toBe(false)
})

it('offers only same-scope lenders and excludes personal credentials when borrowing', async () => {
  const saveKnowledgeConnection = vi.fn().mockResolvedValue({})
  const wrapper = mount(Catalog, { props: { variant: 'knowledge' }, global: setup({ saveKnowledgeConnection }) })
  await flushPromises()
  expect(wrapper.text()).toContain('No knowledge sources connected yet.')
  await wrapper.getComponent(SettingsAddButton).trigger('click')
  await wrapper.getComponent(SettingsProviderEntry).trigger('click')
  const form = wrapper.get('form')
  const choices = form.get('select[aria-label=Sign-in]')
  expect(choices.findAll('option').map(option => option.attributes('value'))).toEqual(['device', ''])
  expect(form.find('[type=password]').exists()).toBe(false)
  await choices.setValue('')
  await form.get('[type=password]').setValue('private')
  await choices.setValue('device')
  await form.get('input[aria-label=Address]').setValue(' https://wiki.example.org ')
  await form.get('input[aria-label="Which documents"]').setValue(' space = ENG ')
  await form.trigger('submit')
  await flushPromises()
  expect(saveKnowledgeConnection).toHaveBeenCalledExactlyOnceWith(scope, expect.objectContaining({
    provider: 'docs', borrowConnectionId: 'device', auth: TrackerAuthMethod.UNSPECIFIED,
    secret: undefined, oauthClientSecret: undefined, baseUrl: 'https://wiki.example.org', query: 'space = ENG'
  }))
  expect(wrapper.find('form').exists()).toBe(false)
})

it('limits row actions to editors and delegates removal to the owning list', async () => {
  const remove = vi.fn().mockResolvedValue(true)
  const row = mount(SettingsConnectionsRow, {
    global: setup({}),
    props: {
      connection: { ...tracker, auth: TrackerAuthMethod.OAUTH },
      editable: false, remove, description: 'Tracker', status: 'Working', monogram: 'T'
    }
  })
  expect(row.find('button').exists()).toBe(false)
  await row.setProps({ editable: true })
  expect(row.text()).toContain(tt('Authorize'))
  await row.get('[aria-label="Remove My tracker"]').trigger('click')
  expect(remove).not.toHaveBeenCalled()
  await row.get('[aria-label="Confirm name"]').setValue('My tracker')
  await row.findAll('button').find(item => item.text() === 'Confirm')!.trigger('click')
  expect(remove).toHaveBeenCalledOnce()
})

it('keeps retired providers visible and company rows read-only outside admin settings', async () => {
  const deleteConnection = vi.fn().mockResolvedValue(undefined)
  const listConnections = async () => ({
    providers: [provider],
    connections: [
      { ...tracker, provider: 'retired' },
      { ...tracker, scope: TrackerConnectionScope.ADMIN, id: 'company' }
    ]
  })
  const wrapper = mount(Catalog, { props: { variant: 'tracker' }, global: setup({ listConnections, deleteConnection }) })
  await flushPromises()
  const local = wrapper.get('section[aria-label=Local]')
  expect(local.text()).toContain('No longer offered by this server')
  expect(local.find('[role=dialog]').exists()).toBe(false)
  await local.getComponent(SettingsAddButton).trigger('click')
  expect(local.findAllComponents(SettingsProviderEntry).map(tile => tile.props('name'))).toEqual(['Tracker'])
  local.getComponent(SettingsAddDialog).vm.$emit('close')
  expect(wrapper.get('section[aria-label=Global]').find('button').exists()).toBe(false)
  const remove = local.get('[aria-label="Remove My tracker"]')
  await remove.trigger('click')
  expect(deleteConnection).not.toHaveBeenCalled()
  await local.get('[aria-label="Confirm name"]').setValue('My tracker')
  await local.findAll('button').find(item => item.text() === 'Confirm')!.trigger('click')
  expect(deleteConnection).toHaveBeenCalledExactlyOnceWith(scope, 'device')
})

it('preserves the saved query and borrowed sign-in when disabling a knowledge source', async () => {
  const saveKnowledgeConnection = vi.fn().mockResolvedValue(undefined)
  const listKnowledgeConnections = async () => ({
    connections: [create(KnowledgeConnectionSchema, {
      id: 'wiki', scope, name: 'Wiki', provider: 'docs', enabled: true, query: 'space = ENG',
      borrow: { scope, id: 'device' }, options: { expand: 'body' }
    })],
    deviceProviders: [],
    companyProviders: []
  })
  const wrapper = mount(Catalog, { props: { variant: 'knowledge' }, global: setup({ listKnowledgeConnections, saveKnowledgeConnection }) })
  await flushPromises()
  expect(wrapper.find('section[aria-label=Global]').exists()).toBe(false)
  await wrapper.findAll('button').find(button => button.text() === 'Disable')!.trigger('click')
  expect(saveKnowledgeConnection).toHaveBeenCalledExactlyOnceWith(scope, expect.objectContaining({
    id: 'wiki', enabled: false, query: 'space = ENG', borrowConnectionId: 'device', options: { expand: 'body' }
  }))
})

it('does not remove a code host twice while the directory change is pending', async () => {
  const global = { ...setup({}), plugins: [createPinia()] }
  const pending = Promise.withResolvers<undefined>()
  const deleteConnection = vi.fn(() => pending.promise)
  const connections = vi.fn(async () => ({ connections: [{ id: 'one', type: ProviderType.GITLAB, displayName: 'Team', healthy: true }] }))
  vi.stubGlobal('reactive', reactive)
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  vi.stubGlobal('useVcsStore', () => ({
    connected: true, getVcsStatus: async () => ({ clis: [] }), listUserConnections: async () => ({ connections: [] }), listConnections: connections, deleteConnection
  }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  const remove = wrapper.get('button[aria-label="Remove Team"]')
  await Promise.all([remove.trigger('click'), remove.trigger('click')])
  expect(deleteConnection).not.toHaveBeenCalled()
  await wrapper.get('[aria-label="Confirm name"]').setValue('Team')
  const confirm = wrapper.findAll('button').find(item => item.text() === 'Confirm')!
  await Promise.all([confirm.trigger('click'), confirm.trigger('click')])
  expect(deleteConnection).toHaveBeenCalledExactlyOnceWith({ id: 'one' })
  pending.resolve(undefined)
  await flushPromises()
  expect(connections).toHaveBeenCalledTimes(2)
  expect(remove.attributes('disabled')).toBeUndefined()
})

it('keeps newer code host rows and ignores a superseded CLI failure', async () => {
  const global = { ...setup({}), plugins: [createPinia()] }
  const previous = Promise.withResolvers<{ connections: typeof current[] }>()
  const cli = Promise.withResolvers<{ clis: never[] }>()
  const current = { id: 'one', type: ProviderType.GITLAB, displayName: 'Current' }
  const connections = vi.fn().mockResolvedValueOnce({ connections: [] }).mockReturnValueOnce(previous.promise).mockResolvedValueOnce({ connections: [current] })
  const clis = vi.fn().mockResolvedValueOnce({ clis: [] }).mockReturnValueOnce(cli.promise).mockResolvedValueOnce({ clis: [] })
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  vi.stubGlobal('useVcsStore', () => ({ connected: true, getVcsStatus: clis, listUserConnections: async () => ({ connections: [] }), listConnections: connections }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  const refresh = wrapper.findAll('button').find(button => button.text() === 'Refresh')!
  await refresh.trigger('click')
  await flushPromises()
  await refresh.trigger('click')
  await flushPromises()
  expect(wrapper.find('[aria-label="Remove Current"]').exists()).toBe(true)
  previous.resolve({ connections: [{ ...current, displayName: 'Previous' }] })
  cli.reject(new Error('[internal] old CLI error'))
  await flushPromises()
  expect(wrapper.find('[aria-label="Remove Current"]').exists()).toBe(true)
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

it('does not start an administrator request after the code host section closes', async () => {
  const global = { ...setup({}), plugins: [createPinia()] }
  const pending = Promise.withResolvers<{ connections: never[] }>()
  const connections = vi.fn(async () => [])
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  vi.stubGlobal('useVcsStore', () => ({
    connected: true, getVcsStatus: async () => ({ clis: [] }), listUserConnections: () => pending.promise, listConnections: connections
  }))
  const wrapper = mount(CodeHosts, { global })
  wrapper.unmount()
  pending.resolve({ connections: [] })
  await flushPromises()
  expect(connections).not.toHaveBeenCalled()
})

it('releases a pending directory change on reconnect and skips its late refresh', async () => {
  const pinia = createPinia()
  const global = { ...setup({}), plugins: [pinia] }
  const pending = Promise.withResolvers<undefined>()
  const connections = vi.fn(async () => ({ connections: [{ id: 'one', type: ProviderType.GITLAB, displayName: 'Team', healthy: true }] }))
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  vi.stubGlobal('useVcsStore', () => ({
    connected: true, getVcsStatus: async () => ({ clis: [] }), listUserConnections: async () => ({ connections: [] }), listConnections: connections, deleteConnection: () => pending.promise
  }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  const selector = 'button[aria-label="Remove Team"]'
  await wrapper.get(selector).trigger('click')
  await wrapper.get('[aria-label="Confirm name"]').setValue('Team')
  await wrapper.findAll('button').find(item => item.text() === 'Confirm')!.trigger('click')
  expect(wrapper.get(selector).attributes('disabled')).toBeDefined()
  useSessionStore(pinia).transport = new MockTransport()
  await flushPromises()
  expect(wrapper.get(selector).attributes('disabled')).toBeUndefined()
  expect(connections).toHaveBeenCalledTimes(2)
  pending.resolve(undefined)
  await flushPromises()
  expect(connections).toHaveBeenCalledTimes(2)
})

it('retires pending tests and their feedback when connection fields change', async () => {
  const old = Promise.withResolvers<never>()
  const testConnection = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce({ ok: true, login: 'alice' })
  const wrapper = mount(Catalog, { props: { variant: 'tracker' }, global: setup({ testConnection }) })
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Change')!.trigger('click')
  const form = wrapper.get('form')
  const button = form.findAll('button').find(item => item.text() === 'Test')!
  const secret = form.get('[type=password]')
  await secret.setValue('first')
  await button.trigger('click')
  await secret.setValue('second')
  expect(button.attributes('disabled')).toBeUndefined()
  await button.trigger('click')
  await flushPromises()
  expect(testConnection).toHaveBeenLastCalledWith(scope, { draft: expect.objectContaining({ secret: 'second' }) })
  old.reject(new Error('[unavailable] Obsolete credentials'))
  await flushPromises()
  expect(form.get('[role=status]').text()).toContain('alice')
  await secret.setValue('third')
  expect(form.get('[role=status]').text()).toBe('')
})

it('blocks blank GitLab submissions and keeps newer edits when an earlier save succeeds', async () => {
  const global = { ...setup({}), plugins: [createPinia()] }
  const pending = Promise.withResolvers<object>()
  const putGitLab = vi.fn(() => pending.promise)
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  vi.stubGlobal('useVcsStore', () => ({
    connected: true, getVcsStatus: async () => ({ clis: [] }), listUserConnections: async () => ({ connections: [] }), listConnections: async () => ({ connections: [] }), putConnection: putGitLab
  }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  await wrapper.findAllComponents(SettingsProviderPreset)[1]!.get('button').trigger('click')
  const form = wrapper.get('form')
  await form.get('[aria-label="GitLab URL"]').setValue(' ')
  await form.trigger('submit')
  expect(putGitLab).not.toHaveBeenCalled()
  await form.get('[aria-label="GitLab URL"]').setValue('https://gitlab.example')
  await form.get('[aria-label="OAuth application secret"]').setValue('submitted')
  await form.trigger('submit')
  await form.get('[aria-label="Webhook secret"]').setValue('later')
  pending.resolve({ connection: {} })
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>('[aria-label="Webhook secret"]').element.value).toBe('later')
  expect(wrapper.get<HTMLInputElement>('[aria-label="OAuth application secret"]').element.value).toBe('')
})

it('disables only GitHub registration while its manifest is being prepared', async () => {
  const pinia = createPinia()
  const global = { ...setup({}), plugins: [pinia] }
  const pending = Promise.withResolvers<never>()
  const manifest = vi.spyOn(useVcsStore(pinia), 'getGitHubAppManifest').mockReturnValueOnce(pending.promise)
  vi.stubGlobal('useUsersStore', () => ({ isAdmin: async () => true }))
  vi.stubGlobal('useVcsStore', () => ({
    connected: true, getVcsStatus: async () => ({ clis: [] }), listUserConnections: async () => ({ connections: [] }), listConnections: async () => ({ connections: [] })
  }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  for (const preset of wrapper.findAllComponents(SettingsProviderPreset)) await preset.get('button').trigger('click')
  const [github, gitlab] = wrapper.findAll('form')
  await github!.trigger('submit')
  expect(manifest).toHaveBeenCalledOnce()
  expect(github!.get('button[type=submit]').attributes('disabled')).toBeDefined()
  expect(gitlab!.get('button[type=submit]').attributes('disabled')).toBeUndefined()
  pending.reject(new Error('Try again'))
  await flushPromises()
  expect(github!.get('button[type=submit]').attributes('disabled')).toBeUndefined()
})

it('renders account status and scoped actions in the shared provider row', async () => {
  const pinia = createPinia()
  const global = { ...setup({}), plugins: [pinia] }
  const revoke = vi.spyOn(useVcsStore(pinia), 'revokeUserAuth').mockResolvedValue(create(RevokeUserAuthResponseSchema))
  const userConnections = vi.fn(async () => ({ connections: [
    { connectionId: 'personal', type: ProviderType.GITHUB, state: State.CONNECTED, login: 'alex', host: 'github.com' },
    { connectionId: 'shared', type: ProviderType.GITLAB, state: State.NOT_CONNECTED, host: 'gitlab.com', canWrite: true }
  ] }))
  vi.stubGlobal('useVcsStore', () => ({ connected: true, getVcsStatus: async () => ({ clis: [] }), listUserConnections: userConnections }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  const [personal, shared] = wrapper.findAllComponents(SettingsProviderPreset)
  expect(personal!.text()).toContain('Signed in as alex on github.com')
  expect(personal!.findAll('button')).toHaveLength(1)
  expect(personal!.get('button').text()).toBe('Disconnect')
  expect(shared!.text()).toContain('access token on gitlab.com')
  expect(shared!.get('button').text()).toBe('Connect')
  await personal!.get('button').trigger('click')
  await flushPromises()
  expect(revoke).toHaveBeenCalledExactlyOnceWith({ connectionId: 'personal' })
  expect(userConnections).toHaveBeenCalledTimes(2)
})

it('separates signed-in hosts from connection errors and keeps diagnostics in details', async () => {
  const global = { ...setup({}), plugins: [createPinia()] }
  vi.stubGlobal('useVcsStore', () => ({
    connected: true,
    getVcsStatus: async () => ({ clis: [{ installed: true, name: 'glab', hosts: [
      { host: 'private.example', login: 'alice' },
      { host: 'other.example', problem: '401 Unauthorized' }
    ] }] }),
    listUserConnections: async () => ({ connections: [] })
  }))
  const wrapper = mount(CodeHosts, { global })
  await flushPromises()
  expect(wrapper.text()).toContain('alice')
  const details = wrapper.get('details')
  expect(details.attributes('open')).toBeUndefined()
  expect(details.get('summary').text()).toContain('Sign in again')
  expect(details.get('summary').text()).not.toContain('401')
  expect(details.text()).toContain('401 Unauthorized')
})

it('requires a fresh secret after changing a saved endpoint, even on keyboard submit', async () => {
  const testConnection = vi.fn().mockResolvedValue({ ok: true })
  const saveConnection = vi.fn()
  const wrapper = mount(Catalog, { props: { variant: 'tracker' }, global: setup({ saveConnection, testConnection }) })
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Change')!.trigger('click')
  const form = wrapper.get('form')
  const secret = form.get<HTMLInputElement>('[type=password]')
  await secret.setValue('for-original')
  await form.get('[aria-label=Address]').setValue('https://other.example.org')
  expect(secret.element.value).toBe('')
  const test = form.findAll('button').find(button => button.text() === 'Test')!
  await test.trigger('click')
  await form.trigger('submit')
  expect(testConnection).not.toHaveBeenCalled()
  expect(saveConnection).not.toHaveBeenCalled()
  expect(form.text()).toContain('Enter the secret again')
  await secret.setValue('fresh')
  await test.trigger('click')
  expect(testConnection).toHaveBeenCalledExactlyOnceWith(scope, { draft: expect.objectContaining({
    baseUrl: 'https://other.example.org', secret: 'fresh'
  }) })
})

it('closes the tracker editor and discards the token when a new server offers the same tracker', async () => {
  const connection = ref(1)
  const global = setup({})
  Object.defineProperty(trackers(), 'connection', { get: () => connection.value })
  const wrapper = mount(Catalog, { props: { variant: 'tracker' }, global })
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Change')!.trigger('click')
  await wrapper.get('input[type=password]').setValue('old-token')
  connection.value++
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.findAll('button').find(button => button.text() === 'Change')!.trigger('click')
  expect(wrapper.get<HTMLInputElement>('input[type=password]').element.value).toBe('')
})
