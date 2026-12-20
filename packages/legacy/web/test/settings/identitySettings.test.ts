// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AppExternalLink from '~~/modules/platform/components/AppExternalLink.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import Ldap from '~/components/settings/identity/Ldap.vue'
import SettingsIdentityLdapFields from '~/components/settings/identity/LdapFields.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import Provisioning from '~/components/settings/identity/Provisioning.vue'
import SettingsIdentityProviderFields from '~/components/settings/identity/ProviderFields.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import SettingsProviderTile from '~/components/settings/provider/Tile.vue'
import Sso from '~/components/settings/identity/Sso.vue'
import { emptySsoProvider } from '~/lib/enterprise/types'
import { emptyLdapSettings, type LdapSettings } from '~/lib/users/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'
import UiToggle from '~~/modules/ui/components/form/toggle/Toggle.vue'
import UiSettingsRow from '~~/modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function setup(store: object, writable = true) {
  const load = vi.fn()
  const slot = { template: '<div><slot /></div>' }
  for (const [name, value] of Object.entries({
    tt, computed, ref,
    useAccess: () => ({ can: (key: string) => writable && key === 'sign_in.write' }),
    useRoles: () => ({ roles: ref([]), load }),
    useUsersStore: () => store,
    useEnterpriseStore: () => store,
    useToast: () => ({ add: vi.fn() })
  })) vi.stubGlobal(name, value)
  const global = {
    mocks: { tt },
    components: { AppExternalLink, SettingsProviderTile, SettingsProviderEntry, SettingsAddButton, SettingsAddDialog, SettingsIdentityLdapFields, SettingsIdentityProviderFields, UiField, UiButton, UiInput, UiTextarea, UiToggle, UiSettingsRow, UiSettingsToggle },
    stubs: {
      UiMonogram: true, UiModal: slot, UiIconButton: true, UiSettingsSection: slot, UiNotice: slot, UiSelect: true,
      SettingsIdentityMappings: true, SettingsIdentityAttributes: true, UiIcon: true, SettingsSecret: true
    }
  }
  return { global, load }
}

it('keeps the LDAP editor closed when the initial directory read fails', async () => {
  const pending = Promise.withResolvers<LdapSettings>()
  const getLdap = vi.fn(() => pending.promise)
  const { global, load } = setup({ getLdap })
  const wrapper = mount(Ldap, { global })
  expect(wrapper.find('form').exists()).toBe(false)
  pending.reject(new Error('[unavailable] Directory unavailable'))
  await flushPromises()
  expect(wrapper.text()).toContain('Directory unavailable')
  expect(wrapper.find('form').exists()).toBe(false)
  expect(getLdap).toHaveBeenCalledOnce()
  expect(load).toHaveBeenCalledOnce()
})

it('keeps LDAP draft parsing and save independent of the two mutually exclusive checks', async () => {
  const request = Promise.withResolvers<LdapSettings>()
  const setLdap = vi.fn(() => request.promise)
  const check = Promise.withResolvers<undefined>()
  const testLdapUser = vi.fn(() => check.promise)
  const { global, load } = setup({ getLdap: emptyLdapSettings, setLdap, testLdapUser })
  const wrapper = mount(Ldap, { global })
  await flushPromises()
  expect(load).toHaveBeenCalledOnce()
  const switches = wrapper.findAll('[role="switch"]')
  expect(switches.map(toggle => toggle.attributes('aria-label'))).toEqual([
    'Enable LDAP sign-in', 'Use StartTLS', 'Skip certificate verification', 'Create accounts on first sign-in'
  ])
  await wrapper.get('[aria-label="Use StartTLS"]').trigger('click')
  expect(setLdap).not.toHaveBeenCalled()
  await wrapper.get('textarea[aria-label="LDAP server URLs"]').setValue('ldap://one, ldap://two\nldap://three')
  const login = wrapper.get('input[aria-label="Login to look up"]')
  await login.setValue('  user  ')
  await login.trigger('keydown', { key: 'Enter' })
  await login.trigger('keydown', { key: 'Enter' })
  expect(testLdapUser).toHaveBeenCalledOnce()
  expect(testLdapUser).toHaveBeenCalledWith(expect.anything(), 'user')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(setLdap).toHaveBeenCalledOnce()
  expect(setLdap).toHaveBeenCalledWith(expect.objectContaining({ startTls: true, urls: ['ldap://one', 'ldap://two', 'ldap://three'] }))
  check.reject(new Error('[failed] Invalid login'))
  request.reject(new Error('[invalid] Bad config'))
  await flushPromises()
  expect(wrapper.text()).toContain('Invalid login')
  expect(wrapper.text()).toContain('Bad config')
  expect(wrapper.text()).not.toContain('[invalid]')
})

it('ignores a stale LDAP check and retains a replacement password during save', async () => {
  const saved = Promise.withResolvers<LdapSettings>()
  const check = Promise.withResolvers<never>()
  const { global } = setup({ getLdap: emptyLdapSettings, setLdap: () => saved.promise, testLdapUser: () => check.promise })
  const wrapper = mount(Ldap, { global })
  await flushPromises()
  const login = wrapper.get('input[aria-label="Login to look up"]')
  const password = wrapper.get<HTMLInputElement>('input[aria-label="Bind password"]')
  await login.setValue('first')
  await login.trigger('keydown', { key: 'Enter' })
  await login.setValue('second')
  check.reject(new Error('First login failed'))
  await flushPromises()
  expect(wrapper.text()).not.toContain('First login failed')
  await password.setValue('submitted')
  await wrapper.get('form').trigger('submit')
  await password.setValue('later')
  saved.resolve(emptyLdapSettings())
  await flushPromises()
  expect(password.element.value).toBe('later')
})

it('isolates each LDAP check and save and reloads the accepted form without its password', async () => {
  const original: LdapSettings = {
    ...emptyLdapSettings(), localLogin: 'break_glass', breakGlassLogins: ['root'],
    roleMappings: [{ group: 'engineering', role: 'user' }]
  }
  const testLdap = vi.fn(async (_settings: LdapSettings) => ({ ok: true, message: 'Connected' }))
  const setLdap = vi.fn(async (settings: LdapSettings) => ({ ...settings, bindPassword: '', bindPasswordSet: true }))
  const { global } = setup({ getLdap: () => original, testLdap, setLdap })
  const wrapper = mount(Ldap, { global })
  await flushPromises()
  const password = wrapper.get('input[aria-label="Bind password"]')
  const logins = wrapper.get('textarea[aria-label="Break-glass logins"]')
  await password.setValue('test-only')
  await logins.setValue('root, backup\nbackup')
  await wrapper.findAll('button').find(button => button.text() === 'Test connection')!.trigger('click')
  await flushPromises()
  const checked = testLdap.mock.calls[0]![0]
  expect(checked.breakGlassLogins).toEqual(['root', 'backup', 'backup'])
  expect(checked.roleMappings[0]).not.toBe(original.roleMappings[0])
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  const submitted = setLdap.mock.calls[0]![0]
  expect(submitted).toEqual(checked)
  expect(submitted.roleMappings[0]).not.toBe(checked.roleMappings[0])
  expect(password.element).toMatchObject({ value: '' })
  expect(logins.element).toMatchObject({ value: 'root\nbackup\nbackup' })
})

it('prevents an auditor from submitting a disabled directory form', async () => {
  const setLdap = vi.fn()
  const { global } = setup({ getLdap: emptyLdapSettings, setLdap }, false)
  const wrapper = mount(Ldap, { global })
  await flushPromises()
  await wrapper.get('form').trigger('submit')
  expect(setLdap).not.toHaveBeenCalled()
})

it('blocks repeated token submissions and releases the lock on refusal', async () => {
  const pending = Promise.withResolvers<undefined>()
  const createScimToken = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ token: { name: 'One' }, value: 'example' })
  const getScim = vi.fn(async () => ({ roleMappings: [], tokens: [] }))
  const { global } = setup({ getScim, createScimToken })
  const wrapper = mount(Provisioning, { global })
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.findAll('button').find(button => button.text() === 'Add token')!.trigger('click')
  await wrapper.get('input').setValue('One')
  const form = wrapper.get('form')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(createScimToken).toHaveBeenCalledOnce()
  pending.reject(new Error('Denied'))
  await flushPromises()
  expect(wrapper.text()).toContain('Denied')
  await form.trigger('submit')
  await flushPromises()
  expect(createScimToken).toHaveBeenCalledTimes(2)
  expect(getScim).toHaveBeenCalledTimes(2)
  expect(wrapper.text()).not.toContain('Denied')
})

it('keeps newer SCIM names and rule edits across token refresh and rule save', async () => {
  const pending = Promise.withResolvers<{ token: { name: string }, value: string }>()
  const original = [{ group: 'original', role: 'user' }]
  const changed = [{ group: 'changed', role: 'user' }]
  const newer = [{ group: 'newer', role: 'user' }]
  const saved = Promise.withResolvers<typeof original>()
  const setScimMappings = vi.fn(() => saved.promise)
  const { global } = setup({
    getScim: async () => ({ roleMappings: original, tokens: [] }),
    createScimToken: () => pending.promise, setScimMappings
  })
  const wrapper = mount(Provisioning, { global })
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.findAll('button').find(button => button.text() === 'Add token')!.trigger('click')
  const name = wrapper.get<HTMLInputElement>('input')
  const mappings = wrapper.getComponent('settings-identity-mappings-stub')
  await name.setValue('First')
  await wrapper.get('form').trigger('submit')
  await name.setValue('Next')
  mappings.vm.$emit('update:modelValue', changed)
  pending.resolve({ token: { name: 'First' }, value: 'test-only' })
  await flushPromises()
  expect(name.element.value).toBe('Next')
  const save = wrapper.findAll('button').find(button => button.text() === 'Save rules')!
  await save.trigger('click')
  expect(setScimMappings).toHaveBeenCalledWith(changed)
  mappings.vm.$emit('update:modelValue', newer)
  saved.resolve(changed)
  await flushPromises()
  await save.trigger('click')
  expect(setScimMappings).toHaveBeenLastCalledWith(newer)
})

it('opens the SSO editor after loading the provider list and policy together', async () => {
  const testSso = vi.fn()
  const { global, load } = setup({
    testSso,
    listSso: async () => [],
    getSsoSettings: async () => ({ requireSso: false, breakGlassLogins: ['root'] }),
    getMfaPolicy: async () => ({ required: false, roles: [], exemptSso: false })
  })
  const wrapper = mount(Sso, { global })
  await flushPromises()
  expect(load).toHaveBeenCalledOnce()
  expect(wrapper.get('textarea[aria-label="Break-glass logins"]').element).toMatchObject({ value: 'root' })
  await wrapper.getComponent(SettingsAddButton).trigger('click')
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.findAllComponents(SettingsProviderEntry)[1]!.trigger('click')
  expect(wrapper.getComponent(SettingsAddDialog).find('form[aria-label="SAML provider"]').exists()).toBe(true)
  wrapper.getComponent(SettingsAddDialog).vm.$emit('back')
  await flushPromises()
  await wrapper.getComponent(SettingsProviderEntry).trigger('click')
  expect(wrapper.getComponent(SettingsAddDialog).props('title')).toBe('Add OIDC provider')
  const editor = wrapper.get('form[aria-label="OIDC provider"]')
  const name = editor.get<HTMLInputElement>('input[aria-label="Name on the sign-in button"]')
  expect(name.element.required).toBe(true)
  await name.setValue('Example')
  const secret = editor.get('input[type="password"]')
  expect(secret.attributes('autocomplete')).toBe('new-password')
  await secret.setValue('test-only')
  await editor.get('textarea[aria-label="Allowed groups, one per line"]').setValue('Team A\nTeam B')
  await editor.findAll('button').find(button => button.text() === 'Test')!.trigger('click')
  expect(testSso).toHaveBeenCalledWith(expect.objectContaining({
    name: 'Example', clientSecret: 'test-only', allowedGroups: ['Team A', 'Team B']
  }))
})

it('preserves a rejected sign-in requirement draft and its error until a successful retry', async () => {
  const getSsoSettings = vi.fn(async () => ({ requireSso: false, breakGlassLogins: ['old'] }))
  const setSsoSettings = vi.fn().mockRejectedValueOnce(new Error('[invalid_argument] Invalid recovery login'))
  const { global } = setup({
    listSso: async () => [],
    getSsoSettings,
    setSsoSettings,
    getMfaPolicy: async () => ({ required: false, roles: [], exemptSso: false })
  })
  const wrapper = mount(Sso, { global })
  await flushPromises()
  const logins = wrapper.get('textarea[aria-label="Break-glass logins"]')
  await wrapper.get('[aria-label="Require SSO"]').trigger('click')
  expect(setSsoSettings).not.toHaveBeenCalled()
  await logins.setValue('new\nnew')
  const save = wrapper.findAll('button').find(button => button.text() === 'Save')!
  await save.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('Invalid recovery login')
  expect(logins.element).toMatchObject({ value: 'new\nnew' })
  expect(getSsoSettings).toHaveBeenCalledOnce()
  const settings = { requireSso: true, breakGlassLogins: ['new'] }
  setSsoSettings.mockResolvedValueOnce(settings)
  getSsoSettings.mockResolvedValueOnce(settings)
  await save.trigger('click')
  await flushPromises()
  expect(setSsoSettings).toHaveBeenLastCalledWith(settings)
  expect(getSsoSettings).toHaveBeenCalledTimes(2)
  expect(logins.element).toMatchObject({ value: 'new' })
  expect(wrapper.text()).not.toContain('Invalid recovery login')
})

it('updates MFA immediately and restores a refused switch independently of the SSO draft', async () => {
  const policy = { required: true, roles: [], exemptSso: false }
  const request = Promise.withResolvers<typeof policy>()
  const setMfaPolicy = vi.fn().mockReturnValueOnce(request.promise).mockRejectedValueOnce(new Error('Denied'))
  const { global } = setup({
    listSso: async () => [],
    getSsoSettings: async () => ({ requireSso: false, breakGlassLogins: [] }),
    getMfaPolicy: async () => ({ ...policy, required: false }),
    setMfaPolicy
  })
  const wrapper = mount(Sso, { global })
  await flushPromises()
  await wrapper.get('[aria-label="Require SSO"]').trigger('click')
  await wrapper.get('[aria-label="Require a second factor"]').trigger('click')
  const other = wrapper.get('[aria-label="Do not ask people signing in through SSO"]')
  expect(other.attributes('disabled')).toBeDefined()
  await other.trigger('click')
  expect(setMfaPolicy).toHaveBeenCalledOnce()
  request.resolve(policy)
  await flushPromises()
  expect(setMfaPolicy).toHaveBeenCalledWith(policy)
  const trust = wrapper.get('[aria-label="Do not ask people signing in through SSO"]')
  await trust.trigger('click')
  await flushPromises()
  expect(setMfaPolicy).toHaveBeenLastCalledWith({ ...policy, exemptSso: true })
  expect(trust.attributes('aria-checked')).toBe('false')
  expect(wrapper.get('[aria-label="Require SSO"]').attributes('aria-checked')).toBe('true')
})

it('preserves unsaved recovery settings while changing providers without editing the server snapshot', async () => {
  const snapshot = { requireSso: false, breakGlassLogins: ['root'] }
  const provider = { ...emptySsoProvider(), name: 'Corp', id: 'corp' }
  const getSsoSettings = vi.fn(async () => snapshot)
  const getMfaPolicy = vi.fn(async () => ({ required: false, roles: [], exemptSso: false }))
  const listSso = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([provider]).mockResolvedValueOnce([])
  const { global } = setup({ listSso, getSsoSettings, getMfaPolicy, saveSso: async () => provider, deleteSsoProvider: vi.fn() })
  const wrapper = mount(Sso, { global })
  await flushPromises()
  const click = async (label: string) => {
    await wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
    await flushPromises()
  }
  await click('Add provider')
  await click('OpenID Connect (OIDC)')
  await wrapper.get('[aria-label="Name on the sign-in button"]').setValue(provider.name)
  const logins = wrapper.get<HTMLTextAreaElement>('[aria-label="Break-glass logins"]')
  await logins.setValue('new admin')
  await wrapper.get('[aria-label="Require SSO"]').trigger('click')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(logins.element.value).toBe('new admin')
  await click('Delete')
  await click('Confirm delete')
  expect(logins.element.value).toBe('new admin')
  expect(wrapper.get('[aria-label="Require SSO"]').attributes('aria-checked')).toBe('true')
  expect(snapshot.requireSso).toBe(false)
  expect(listSso).toHaveBeenCalledTimes(3)
  expect(getSsoSettings).toHaveBeenCalledOnce()
  expect(getMfaPolicy).toHaveBeenCalledOnce()
})

it('ignores an older policy refresh when a newer recovery draft has been entered', async () => {
  const snapshot = { requireSso: false, breakGlassLogins: ['old'] }
  const saved = { requireSso: false, breakGlassLogins: ['saved'] }
  const pending = Promise.withResolvers<typeof snapshot>()
  const getSsoSettings = vi.fn().mockResolvedValueOnce(snapshot).mockReturnValueOnce(pending.promise)
  const listSso = vi.fn(async () => [])
  const getMfaPolicy = vi.fn(async () => ({ required: false, roles: [], exemptSso: false }))
  const { global } = setup({ listSso, getSsoSettings, getMfaPolicy, setSsoSettings: async () => saved })
  const wrapper = mount(Sso, { global })
  await flushPromises()
  const logins = wrapper.get<HTMLTextAreaElement>('[aria-label="Break-glass logins"]')
  await logins.setValue('saved')
  await wrapper.findAll('button').find(button => button.text() === 'Save')!.trigger('click')
  await flushPromises()
  expect(getSsoSettings).toHaveBeenCalledTimes(2)
  await logins.setValue('newer')
  pending.resolve(saved)
  await flushPromises()
  expect(logins.element.value).toBe('newer')
  expect(listSso).toHaveBeenCalledOnce()
  expect(getMfaPolicy).toHaveBeenCalledOnce()
})

async function setupProviders(overrides: object) {
  const first = {
    ...emptySsoProvider(), id: 'first', name: 'First', roleMappings: [{ group: 'team', role: 'user' }],
    scopes: ['groups'], allowedDomains: ['example.org'], clientSecretSet: true
  }
  const second = { ...emptySsoProvider('saml'), id: 'second', name: 'Second' }
  const listSso = vi.fn(async () => [first, second])
  const { global } = setup({
    listSso,
    getSsoSettings: async () => ({ requireSso: false, breakGlassLogins: [] }),
    getMfaPolicy: async () => ({ required: false, roles: [], exemptSso: false }),
    ...overrides
  })
  const wrapper = mount(Sso, { global })
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text().startsWith(label))!.trigger('click')
  const name = () => wrapper.get<HTMLInputElement>('input[aria-label="Name on the sign-in button"]')
  return { wrapper, click, name, first, listSso }
}

it('tests and saves separate provider snapshots, keeping later edits and clearing only submitted secrets', async () => {
  const pending = Promise.withResolvers<ReturnType<typeof emptySsoProvider>>()
  const saveSso = vi.fn((_provider: ReturnType<typeof emptySsoProvider>) => pending.promise)
  const testSso = vi.fn(async (_provider: ReturnType<typeof emptySsoProvider>) => ({ ok: true, checks: [], signInTestUrl: 'https://server.test/test' }))
  const { wrapper, click, name, first } = await setupProviders({ testSso, saveSso })
  await click('First')
  await wrapper.get('input[type="password"]').setValue('test-only')
  await wrapper.get('[placeholder="groups"]').setValue(' groups   teams ')
  await click('Test')
  await flushPromises()
  expect(wrapper.get('[role="status"] a').attributes()).toMatchObject({ href: 'https://server.test/test', rel: 'noopener noreferrer' })
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(saveSso).toHaveBeenCalledOnce()
  const submitted = saveSso.mock.calls[0]![0]
  const checked = testSso.mock.calls[0]![0]
  expect(submitted).toEqual(checked)
  expect(submitted.scopes).toEqual(['groups', 'teams'])
  expect(submitted.roleMappings[0]).not.toBe(checked.roleMappings[0])
  expect(checked.roleMappings[0]).not.toBe(first.roleMappings[0])
  await name().setValue('New draft')
  expect(wrapper.find('[role="status"]').exists()).toBe(false)
  pending.resolve({ ...submitted, clientSecret: '', redirectUri: '/accepted' })
  await flushPromises()
  expect(wrapper.text()).toContain('/accepted')
  expect(name().element.value).toBe('New draft')
  expect(wrapper.get('input[type="password"]').element).toMatchObject({ value: '' })
  expect(first.name).toBe('First')
})

it('keeps a different provider open after pending checks and saves finish', async () => {
  const checked = Promise.withResolvers<{ ok: boolean, checks: never[], signInTestUrl: string }>()
  const saved = Promise.withResolvers<ReturnType<typeof emptySsoProvider>>()
  const { wrapper, click, name, listSso } = await setupProviders({ testSso: () => checked.promise, saveSso: () => saved.promise })
  await click('First')
  await click('Test')
  await wrapper.get('form').trigger('submit')
  await click('Second')
  checked.resolve({ ok: true, checks: [], signInTestUrl: '/first' })
  await flushPromises()
  expect(wrapper.find('[role="status"]').exists()).toBe(false)
  saved.resolve({ ...emptySsoProvider(), id: 'first', name: 'Saved' })
  await flushPromises()
  expect(name().element.value).toBe('Second')
  expect(listSso).toHaveBeenCalledTimes(2)
})

it('scopes delete confirmation and completion to one provider editor', async () => {
  const pending = Promise.withResolvers<undefined>()
  const deleteSsoProvider = vi.fn(() => pending.promise)
  const saveSso = vi.fn()
  const { wrapper, click, name, listSso } = await setupProviders({ deleteSsoProvider, saveSso })
  await click('First')
  await click('Delete')
  await click('Close')
  await click('First')
  expect(wrapper.text()).not.toContain('Confirm delete')
  await click('Delete')
  await flushPromises()
  expect(deleteSsoProvider).not.toHaveBeenCalled()
  await click('Confirm delete')
  expect(deleteSsoProvider).toHaveBeenCalledExactlyOnceWith({ id: 'first' })
  await click('Second')
  await wrapper.get('form').trigger('submit')
  expect(saveSso).not.toHaveBeenCalled()
  pending.resolve(undefined)
  await flushPromises()
  expect(name().element.value).toBe('Second')
  expect(listSso).toHaveBeenCalledTimes(2)
})

it('isolates ordered SCIM mapping requests from the directory and accepted rows', async () => {
  const original = [{ group: 'first', role: 'user' }, { group: 'second', role: 'admin' }]
  const accepted = [{ group: 'accepted', role: 'user' }]
  const setScimMappings = vi.fn(async (_rows: typeof original) => accepted)
  const { global } = setup({ getScim: async () => ({ roleMappings: original, tokens: [] }), setScimMappings })
  const wrapper = mount(Provisioning, { global })
  await flushPromises()
  const mappings = wrapper.getComponent('settings-identity-mappings-stub')
  const submit = async (rules: typeof original) => {
    expect(wrapper.text()).not.toContain('Save rules')
    mappings.vm.$emit('update:modelValue', rules)
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text() === 'Save rules')!.trigger('click')
    await flushPromises()
  }
  await submit(original)
  await submit(accepted)
  const [first, second] = setScimMappings.mock.calls
  expect(first![0]).toEqual(original)
  expect(first![0][0]).not.toBe(original[0])
  expect(second![0]).toEqual(accepted)
  expect(second![0][0]).not.toBe(accepted[0])
})

it('keeps the verified sign-in requirement when an earlier provider refresh finishes last', async () => {
  const old = { requireSso: false, breakGlassLogins: ['old'] }
  const saved = { requireSso: true, breakGlassLogins: ['new'] }
  const refresh = Promise.withResolvers<typeof old>()
  const getSsoSettings = vi.fn().mockResolvedValueOnce(old).mockReturnValueOnce(refresh.promise).mockResolvedValueOnce(saved)
  const getMfaPolicy = vi.fn(async () => ({ required: false, roles: [], exemptSso: false }))
  const { wrapper, click, listSso } = await setupProviders({
    getSsoSettings, getMfaPolicy, saveSso: async (provider: ReturnType<typeof emptySsoProvider>) => provider, setSsoSettings: async () => saved
  })
  await click('First')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(getSsoSettings).toHaveBeenCalledTimes(2)
  const logins = wrapper.get<HTMLTextAreaElement>('[aria-label="Break-glass logins"]')
  await logins.setValue('new')
  await wrapper.get('[aria-label="Require SSO"]').trigger('click')
  await wrapper.findAll('button').filter(button => button.text() === 'Save').at(-1)!.trigger('click')
  await flushPromises()
  refresh.resolve(old)
  await flushPromises()
  expect(logins.element.value).toBe('new')
  expect(wrapper.get('[aria-label="Require SSO"]').attributes('aria-checked')).toBe('true')
  expect(listSso).toHaveBeenCalledTimes(2)
  expect(getSsoSettings).toHaveBeenCalledTimes(3)
  expect(getMfaPolicy).toHaveBeenCalledOnce()
})
