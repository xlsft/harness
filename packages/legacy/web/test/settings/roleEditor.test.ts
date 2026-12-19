// @vitest-environment happy-dom
import { Code, ConnectError } from '@connectrpc/connect'
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { watch, computed, markRaw, onMounted, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Roles from '~/components/settings/users/Roles.vue'
import { useAccess } from '~/composables/users/useAccess'
import { useRoles } from '~/composables/users/useRoles'
import { useAccessStore } from '~/stores/access.store'
import { useEnterpriseStore } from '~/stores/enterprise.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import SettingsUsersQuota from '~/components/settings/users/Quota.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { MockTransport } from '~~/test/fixtures/transport'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function mountRoles() {
  const pinia = createPinia()
  const transport = markRaw(new MockTransport())
  useSessionStore(pinia).transport = transport
  const api = transport.enterprise()
  const read = vi.spyOn(api, 'listRoles')
  for (const [name, value] of Object.entries({ watch, computed, onMounted, reactive, ref, tt, useAccess, useRoles, useEnterpriseStore })) vi.stubGlobal(name, value)
  const wrapper = mount(Roles, {
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { SettingsProviderRemove, SettingsAddButton, SettingsAddDialog, UiField, SettingsUsersQuota, UiInput, UiButton, UiNotice },
      stubs: { UiToggle: true, UiModal: { template: '<div role="dialog"><slot /><slot name="footer" /></div>' }, UiSettingsSection: { template: '<section><slot name="actions" /><slot /></section>' }, UiIcon: true, UiIconButton: true }
    }
  })
  return { api, wrapper, read, access: useAccessStore(pinia) }
}

async function setup() {
  const editor = mountRoles()
  const { wrapper } = editor
  await flushPromises()
  const button = (name: string) => wrapper.findAll('button').find(item => item.text() === name)!
  await button('Add role').trigger('click')
  await wrapper.get('[aria-label="Role name"]').setValue('Reporter')
  return { ...editor, button }
}

it('refreshes the role editor and all pickers with a single read after each mutation', async () => {
  const { read, button, access, wrapper } = await setup()
  expect(read).toHaveBeenCalledTimes(1)
  await button('Create role').trigger('click')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(access.roles.some(role => role.name === 'Reporter')).toBe(true)
  await button('Delete role').trigger('click')
  expect(button('Confirm').attributes('disabled')).toBeDefined()
  await wrapper.get('[aria-label="Confirm name"]').setValue('Reporter')
  await button('Confirm').trigger('click')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(3)
  expect(access.roles.some(role => role.name === 'Reporter')).toBe(false)
})

it('keeps the draft editable when the server refuses creation and skips the refresh', async () => {
  const { api, wrapper, read, button } = await setup()
  vi.spyOn(api, 'createRole').mockRejectedValueOnce(new Error('[permission_denied] Restricted'))
  await button('Create role').trigger('click')
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('Restricted')
  expect(wrapper.get<HTMLInputElement>('[aria-label="Role name"]').element.value).toBe('Reporter')
  expect(read).toHaveBeenCalledOnce()
  await button('Create role').trigger('click')
  await flushPromises()
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect(read).toHaveBeenCalledTimes(2)
})

it('does not reopen a new role after its editor closes during creation', async () => {
  const { api, button, wrapper } = await setup()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof api.createRole>>>()
  vi.spyOn(api, 'createRole').mockReturnValueOnce(pending.promise)
  await button('Create role').trigger('click')
  wrapper.getComponent(SettingsAddDialog).vm.$emit('close')
  pending.resolve(await api.createRole({ name: 'Reporter', description: '', permissions: [] }))
  await flushPromises()
  expect(wrapper.text()).toContain('Reporter')
  expect(wrapper.find('[aria-expanded=true]').exists()).toBe(false)
})

it('requires the role name again after a refused deletion', async () => {
  const { api, button, wrapper } = await setup()
  await button('Create role').trigger('click')
  await flushPromises()
  const remove = vi.spyOn(api, 'deleteRole').mockRejectedValueOnce(new ConnectError('Restricted', Code.PermissionDenied))
  await button('Delete role').trigger('click')
  await wrapper.get('[aria-label="Confirm name"]').setValue('Reporter')
  await button('Confirm').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('Restricted')
  await button('Delete role').trigger('click')
  expect(button('Confirm').attributes('disabled')).toBeDefined()
  expect(remove).toHaveBeenCalledOnce()
})

it('keeps a different role expanded while a confirmed deletion settles', async () => {
  const { api, button, wrapper } = await setup()
  await button('Create role').trigger('click')
  await flushPromises()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof api.deleteRole>>>()
  vi.spyOn(api, 'deleteRole').mockReturnValueOnce(pending.promise)
  await button('Delete role').trigger('click')
  expect(button('Confirm').attributes('disabled')).toBeDefined()
  await wrapper.get('[aria-label="Confirm name"]').setValue('Reporter')
  await button('Confirm').trigger('click')
  const other = wrapper.get('[aria-expanded=false]')
  await other.trigger('click')
  pending.resolve({})
  await flushPromises()
  expect(other.attributes('aria-expanded')).toBe('true')
})

it('skips directory reads if the role editor closes while resolving access', async () => {
  const { wrapper, read, api } = mountRoles()
  const permissions = vi.spyOn(api, 'listPermissions')
  wrapper.unmount()
  await flushPromises()
  expect(read).not.toHaveBeenCalled()
  expect(permissions).not.toHaveBeenCalled()
})

it('allows editing a built-in role budget independently of permission changes', async () => {
  const { wrapper, api } = mountRoles()
  await flushPromises()
  const save = vi.spyOn(api, 'setRoleQuota')
  await wrapper.get('[aria-expanded=false]').trigger('click')
  expect(wrapper.find('[aria-label="Role name"]').exists()).toBe(false)
  const form = wrapper.get('form')
  expect(form.find('button').exists()).toBe(false)
  await form.get('input').setValue('0')
  await form.trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.any(String), { dailyUsd: 0 })
  expect(wrapper.text()).toContain('Daily $0')
})
