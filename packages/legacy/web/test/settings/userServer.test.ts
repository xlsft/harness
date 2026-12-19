// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, markRaw, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsPage from '~/components/settings/Page.vue'
import SettingsUsersFields from '~/components/settings/users/Fields.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import SettingsUsersFrame from '~/components/settings/users/Frame.vue'
import { useAccess } from '~/composables/users/useAccess'
import { useRoles } from '~/composables/users/useRoles'
import type { UsersApi, UserView } from '~/lib/users/types'
import { useAccessStore } from '~/stores/access.store'
import { useConnectionStore } from '~/stores/connection.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useSessionStore } from '~/stores/session.store'
import { useUsersStore } from '~/stores/users.store'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiToggle from '~~/modules/ui/components/form/toggle/Toggle.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiDisclosureRow from '~~/modules/ui/components/layout/disclosure-row/DisclosureRow.vue'
import { MockTransport } from '~~/test/fixtures/transport'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function server() {
  const transport = markRaw(new MockTransport())
  vi.spyOn(transport.enterprise(), 'access').mockResolvedValue({ role: 'admin', capabilities: ['users.read', 'users.write'] })
  return transport
}

function setup(transport: MockTransport) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = transport
  for (const [name, value] of Object.entries({
    computed, onMounted, ref, watch, tt, useAccess, useConnectionStore, usePreferencesStore, useRoles, useUsersStore,
    formatAge: String,
    useEnterpriseStore: () => ({}),
    useSettingsModal: () => ({ section: ref('users'), setSection: vi.fn() }),
    useToast: () => ({ add: vi.fn() })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(SettingsPage, {
    global: {
      components: { SettingsAddButton, SettingsAddDialog, UiButton, UiDisclosureRow, UiField, UiInput, UiToggle, SettingsUsersFields, SettingsUsersFrame },
      mocks: { tt },
      stubs: {
        UiModal: { template: '<div role="dialog"><slot /></div>' }, UiIconButton: true,
        UiSettingsSection: { template: '<section><slot /></section>' },
        UiIcon: true, UiAvatar: true, UiSelect: true, UiNotice: true,
        SettingsSecret: true, SettingsUsersLimits: true, SettingsUsersGroups: true, SettingsUsersConnections: true,
        SettingsAppearanceFrame: true, SettingsAccountUsage: true, SettingsSessionsSandbox: true, SettingsSessionsHooks: true,
        SettingsConnectionsCodeHosts: true, SettingsHostsFrame: true, SettingsConnectionsCatalog: true,
        SettingsHostsRemote: true, SettingsChatFrame: true, SettingsSessionsFrame: true, SettingsSessionsMemory: true,
        SettingsImportFrame: true, SettingsModelsProviders: true, SettingsModelsLocal: true, SettingsModelsAcp: true,
        SettingsSearchFrame: true, SettingsSpeechFrame: true, SettingsModelsImages: true, SettingsComputerFrame: true,
        SettingsHostsSsh: true, SettingsUsersRoles: true, SettingsIdentityLdap: true, SettingsIdentitySso: true,
        SettingsIdentityProvisioning: true, SettingsAuditFrame: true, SettingsPolicyFrame: true, SettingsAccountProfile: true,
        SettingsAboutFrame: true
      }
    }
  })
  const select = (name: string) => wrapper.findAll('[aria-expanded]').find(row => row.text().includes(name))!.trigger('click')
  return { wrapper, session, select }
}

it('loads the new server directory in an open settings page and discards the old response', async () => {
  const first = server()
  const second = server()
  const [user] = await first.users().list()
  const delayed = Promise.withResolvers<UserView[]>()
  const list = vi.spyOn(first.users(), 'list').mockReturnValueOnce(delayed.promise)
  vi.spyOn(second.users(), 'list').mockResolvedValue([{ ...user!, name: 'New account' }])
  const { wrapper, session } = setup(first)
  await flushPromises()
  expect(list).toHaveBeenCalledOnce()
  session.transport = second
  await flushPromises()
  expect(wrapper.text()).toContain('New account')
  delayed.resolve([{ ...user!, name: 'Previous account' }])
  await flushPromises()
  expect(wrapper.text()).not.toContain('Previous account')
  expect(wrapper.text()).toContain('New account')
})

it('clears the selected account and unfinished creation form even if the next server reuses its ID', async () => {
  const { wrapper, session } = setup(server())
  await flushPromises()
  await wrapper.get('[aria-expanded="false"]').trigger('click')
  await wrapper.findAll('button').find(button => button.text() === tt('Add user'))!.trigger('click')
  expect(wrapper.find('form').exists()).toBe(true)
  session.transport = server()
  await flushPromises()
  expect(wrapper.get('[aria-expanded]').attributes('aria-expanded')).toBe('false')
  expect(wrapper.find('form').exists()).toBe(false)
})

it('keeps the directory closed when a replacement server denies access', async () => {
  const { wrapper, session } = setup(server())
  await flushPromises()
  expect(wrapper.findComponent(SettingsUsersFrame).exists()).toBe(true)
  session.transport = null
  await flushPromises()
  expect(wrapper.findComponent(SettingsUsersFrame).exists()).toBe(false)
  const restricted = server()
  vi.mocked(restricted.enterprise().access).mockResolvedValue({ role: 'user', capabilities: [] })
  const list = vi.spyOn(restricted.users(), 'list')
  session.transport = restricted
  await flushPromises()
  expect(restricted.enterprise().access).toHaveBeenCalledOnce()
  expect(wrapper.findComponent(SettingsUsersFrame).exists()).toBe(false)
  expect(list).not.toHaveBeenCalled()
})

it('serializes user creation and keeps the draft available after a refusal', async () => {
  const transport = server()
  const request = Promise.withResolvers<never>()
  const create = vi.spyOn(transport.users(), 'create').mockReturnValueOnce(request.promise)
  const { wrapper } = setup(transport)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === tt('Add user'))!.trigger('click')
  const form = wrapper.get('form')
  await form.get('input').setValue('Taylor')
  const email = form.get('input[type="email"]')
  await email.setValue('taylor@example.com')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(create).toHaveBeenCalledOnce()
  expect(form.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
  request.reject(new Error('Try again'))
  await flushPromises()
  expect(form.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
  await form.trigger('submit')
  await flushPromises()
  expect(create).toHaveBeenCalledTimes(2)
  expect(wrapper.find('form').exists()).toBe(false)
  expect(wrapper.text()).toContain('taylor@example.com')
})

it('keeps a replacement draft when the canceled submission finishes', async () => {
  const transport = server()
  const request = Promise.withResolvers<Awaited<ReturnType<UsersApi['create']>>>()
  vi.spyOn(transport.users(), 'create').mockReturnValueOnce(request.promise)
  const { wrapper } = setup(transport)
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click(tt('Add user'))
  await wrapper.get('form').trigger('submit')
  await click(tt('Cancel'))
  await click(tt('Add user'))
  await wrapper.get('form input').setValue('Another user')
  request.resolve({ user: (await transport.users().list())[0]!, generatedPassword: '' })
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>('form input').element.value).toBe('Another user')
})

it('keeps native password and directory username constraints on the active account fields', async () => {
  const { wrapper } = setup(server())
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === tt('Add user'))!.trigger('click')
  const form = wrapper.get('form')
  const username = form.get<HTMLInputElement>('input[pattern]')
  expect(username.element.required).toBe(false)
  expect(username.element.pattern).toBe('[a-zA-Z0-9_.]{3,30}')
  await form.get('[aria-label="Generate a password"]').trigger('click')
  expect(form.get('input[type="password"]').attributes()).toMatchObject({ minlength: '8', autocomplete: 'new-password' })
  await form.get('[aria-label="Directory user"]').trigger('click')
  expect(username.element.required).toBe(true)
  expect(form.find('input[type="password"]').exists()).toBe(false)
})

it('locks password changes per account and never clears a different user’s draft', async () => {
  const transport = server()
  const pending = Promise.withResolvers<string>()
  const reset = vi.spyOn(transport.users(), 'resetPassword').mockReturnValueOnce(pending.promise)
  const { wrapper, select } = setup(transport)
  await flushPromises()
  await select('Bob')
  await wrapper.get('input[type=password]').setValue('first draft')
  const form = wrapper.get('form')
  await form.trigger('submit')
  await form.trigger('submit')
  await flushPromises()
  expect(reset.mock.calls).toEqual([['usr_bob', { password: 'first draft' }]])
  expect(form.get<HTMLButtonElement>('button[type=submit]').element.disabled).toBe(true)
  await select('You')
  const field = wrapper.get<HTMLInputElement>('input[type=password]')
  expect(field.element.disabled).toBe(false)
  await field.setValue('second draft')
  pending.resolve('')
  await flushPromises()
  expect(field.element.value).toBe('second draft')
})

it('protects the one-time password across account switches until acknowledged', async () => {
  const transport = server()
  const pending = Promise.withResolvers<string>()
  const reset = vi.spyOn(transport.users(), 'resetPassword').mockReturnValueOnce(pending.promise)
  const { wrapper, select } = setup(transport)
  await flushPromises()
  const generate = () => wrapper.findAll('button').find(button => button.text() === tt('Generate new'))!
  await select('Bob')
  await generate().trigger('click')
  await select('You')
  expect(generate().element.disabled).toBe(true)
  pending.resolve('temporary')
  await flushPromises()
  expect(generate().element.disabled).toBe(true)
  expect(reset).toHaveBeenCalledOnce()
  wrapper.getComponent({ name: 'SettingsSecret' }).vm.$emit('done')
  await flushPromises()
  expect(generate().element.disabled).toBe(false)
})

it('keeps the newly selected row open when a confirmed deletion refreshes the directory', async () => {
  const transport = server()
  const pending = Promise.withResolvers<undefined>()
  const remove = vi.spyOn(transport.users(), 'remove').mockReturnValueOnce(pending.promise)
  const list = vi.spyOn(transport.users(), 'list')
  const { wrapper, select } = setup(transport)
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text().startsWith(label))!.trigger('click')
  await select('Ada Lovelace')
  await click(tt('Delete'))
  expect(remove).not.toHaveBeenCalled()
  await click(tt('Confirm delete {0}', ['ada@example.com']))
  await flushPromises()
  expect(remove).toHaveBeenCalledExactlyOnceWith('usr_ada')
  await select('Bob')
  await wrapper.get('input[type=password]').setValue('new draft')
  pending.resolve(undefined)
  await flushPromises()
  expect(list).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[aria-expanded=true]').text()).toContain('Bob')
  expect(wrapper.get<HTMLInputElement>('input[type=password]').element.value).toBe('new draft')
})

it('submits an isolated account snapshot and leaves later form edits out of the request', async () => {
  const transport = server()
  const pending = Promise.withResolvers<Awaited<ReturnType<UsersApi['create']>>>()
  const create = vi.spyOn(transport.users(), 'create').mockReturnValueOnce(pending.promise)
  const { wrapper } = setup(transport)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === tt('Add user'))!.trigger('click')
  const form = wrapper.get('form')
  await form.get('input').setValue('Submitted')
  await form.trigger('submit')
  await form.get('input').setValue('Later')
  expect(create.mock.calls[0]![0].name).toBe('Submitted')
  pending.resolve({ user: (await transport.users().list())[0]!, generatedPassword: '' })
  await flushPromises()
})

it('withdraws an open creation form when the active account loses write permission', async () => {
  const transport = server()
  const { wrapper } = setup(transport)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === tt('Add user'))!.trigger('click')
  await wrapper.get('form input').setValue('Unsaved')
  vi.mocked(transport.enterprise().access).mockResolvedValue({ role: 'auditor', capabilities: ['users.read'] })
  await useAccessStore().load({ force: true })
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  expect(wrapper.text()).toContain('Bob')
  vi.mocked(transport.enterprise().access).mockResolvedValue({ role: 'admin', capabilities: ['users.read', 'users.write'] })
  await useAccessStore().load({ force: true })
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.findAll('button').find(button => button.text() === tt('Add user'))!.trigger('click')
  expect(wrapper.get<HTMLInputElement>('form input').element.value).toBe('')
})

it('expires a destructive action on a different action or a new selection and enables without confirmation', async () => {
  const transport = server()
  const change = vi.spyOn(transport.users(), 'setDisabled')
  const { wrapper, select } = setup(transport)
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await select('Ada Lovelace')
  await click(tt('Delete'))
  await click(tt('Disable'))
  expect(wrapper.text()).not.toContain(tt('Confirm delete {0}', ['ada@example.com']))
  expect(wrapper.text()).toContain(tt('Confirm disable'))
  await select('Ada Lovelace')
  await select('Ada Lovelace')
  await click(tt('Disable'))
  expect(change).not.toHaveBeenCalled()
  await click(tt('Confirm disable'))
  await flushPromises()
  await click(tt('Enable'))
  expect(change.mock.calls).toEqual([['usr_ada', true], ['usr_ada', false]])
  await select('You')
  expect(wrapper.findAll('button').map(button => button.text())).not.toContain(tt('Delete'))
})
