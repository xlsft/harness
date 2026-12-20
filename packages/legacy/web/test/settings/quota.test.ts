// @vitest-environment happy-dom
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Roles from '~/components/settings/users/Roles.vue'
import Groups from '~/components/settings/users/Groups.vue'
import SettingsUsersQuota from '~/components/settings/users/Quota.vue'
import { MockUsersApi } from '~~/test/fixtures/settings/users'
import type { GroupView } from '~/lib/enterprise/types'
import { MockEnterpriseApi } from '~~/test/fixtures/settings/enterprise'
import UiDisclosureRow from '~~/modules/ui/components/layout/disclosure-row/DisclosureRow.vue'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'

afterEach(() => vi.unstubAllGlobals())

async function mountGroups(api: object, permissions = false) {
  const useRoles = () => ({ refresh: async () => [{ id: 'user', name: 'Member', permissions: [] }, { id: 'admin', name: 'Admin', permissions: [] }] })
  const useAccess = () => ({ can: (permission: string) => permission === 'quotas.read' || permission === 'quotas.write' || permission === 'directory.write' })
  for (const [name, value] of Object.entries({ computed, onMounted, ref, watch, tt, useAccess, useRoles, useEnterpriseStore: () => permissions ? { connected: true, ...api } : api })) vi.stubGlobal(name, value)
  const wrapper = mount(permissions ? Roles : Groups, {
    props: { users: await new MockUsersApi().list() },
    global: {
      mocks: { tt },
      components: { SettingsProviderRemove, SettingsAddButton, SettingsAddDialog, UiInput, UiButton, UiDisclosureRow, UiNotice, SettingsUsersQuota },
      stubs: { UiToggle: true, UiModal: { template: '<div role="dialog"><slot /><slot name="footer" /></div>' }, UiSettingsSection: { template: '<section><slot name="actions" /><slot /></section>' }, UiIcon: true, UiIconButton: true }
    }
  })
  await flushPromises()
  return wrapper
}

it('uses the same blank, zero and invalid amount rules for limits and the session budget', async () => {
  const api = {
    listGroups: async () => [],
    getQuotas: async () => ({ roles: { user: { dailyUsd: 10 } }, sessionUsd: 0 }),
    setRoleQuota: vi.fn(),
    setSessionBudget: vi.fn()
  }
  const wrapper = await mountGroups(api)
  const roles = await mountGroups(api, true)
  const [member, admin] = roles.findAll('[aria-expanded]')
  await member!.trigger('click')
  const daily = roles.get<HTMLInputElement>('[aria-label="Daily limit of Member in USD"]')
  const monthly = roles.get<HTMLInputElement>('[aria-label="Monthly limit of Member in USD"]')
  const budget = wrapper.get<HTMLInputElement>('[aria-label="Budget of one session in USD"]')
  expect(daily.element.value).toBe('10')
  expect(budget.element.value).toBe('0')
  const roleForm = roles.get('form')
  const budgetForm = wrapper.get('form')
  await daily.setValue('')
  await monthly.setValue('0')
  await roleForm!.trigger('submit')
  await flushPromises()
  expect(api.setRoleQuota.mock.calls).toStrictEqual([['user', { monthlyUsd: 0 }]])
  await budget.setValue('invalid')
  await budgetForm!.trigger('submit')
  await flushPromises()
  expect(api.setSessionBudget).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('Not an amount: invalid')
  await budget.setValue(' ')
  await budgetForm!.trigger('submit')
  await flushPromises()
  expect(api.setSessionBudget).toHaveBeenCalledWith({ sessionUsd: undefined })
  api.setRoleQuota.mockRejectedValueOnce(new Error('Quota rejected'))
  await admin!.trigger('click')
  const adminForm = roles.get('form')
  await adminForm!.get('input').setValue('12')
  await adminForm!.trigger('submit')
  await flushPromises()
  expect(roles.text()).toContain('Quota rejected')
  expect(adminForm.get<HTMLInputElement>('input').element.value).toBe('12')
  roles.unmount()
  wrapper.unmount()
})

it('refreshes only accepted quota changes and reports accepted membership even when the refresh fails', async () => {
  const api = new MockEnterpriseApi()
  const list = vi.spyOn(api, 'listGroups')
  const save = vi.spyOn(api, 'setGroupQuota').mockRejectedValueOnce(new Error('Quota rejected'))
  const wrapper = await mountGroups(api)
  await wrapper.get('[aria-expanded="false"]').trigger('click')
  const form = wrapper.get('[aria-label="Spend limits of Engineering"]')
  await form.get('input').setValue('10')
  await form.trigger('submit')
  await flushPromises()
  expect(list).toHaveBeenCalledOnce()
  expect(wrapper.text()).toContain('Quota rejected')
  await form.trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenLastCalledWith({ groupId: 'grp_eng', limits: { dailyUsd: 10 } })
  expect(list).toHaveBeenCalledTimes(2)
  expect(wrapper.text()).not.toContain('Quota rejected')
  expect(wrapper.emitted('changed')).toBeUndefined()
  list.mockRejectedValueOnce(new Error('List unavailable'))
  await wrapper.get('input[type="checkbox"]').setValue(true)
  await flushPromises()
  expect(wrapper.text()).toContain('List unavailable')
  expect(wrapper.emitted('changed')).toEqual([[]])
  wrapper.unmount()
})

it('submits a group name once and keeps a different draft typed during the request', async () => {
  const api = new MockEnterpriseApi()
  const request = Promise.withResolvers<GroupView>()
  const create = vi.spyOn(api, 'createGroup').mockReturnValueOnce(request.promise)
  const wrapper = await mountGroups(api)
  await wrapper.getComponent(SettingsAddButton).trigger('click')
  const name = wrapper.get<HTMLInputElement>('[aria-label="New group name"]')
  const form = wrapper.get('form[aria-label="Add group"]')
  const submit = form.get<HTMLButtonElement>('button[type="submit"]')
  await name.setValue('Design')
  await form.trigger('submit')
  await form.trigger('submit')
  await name.setValue('Research')
  expect(create).toHaveBeenCalledExactlyOnceWith('Design')
  expect(submit.element.disabled).toBe(true)
  request.resolve({ id: 'grp_design', name: 'Design', source: 'local', memberIds: [] })
  await flushPromises()
  expect(name.element.value).toBe('Research')
  expect(submit.element.disabled).toBe(false)
  wrapper.unmount()
})

it('expires group removal confirmation when a row closes', async () => {
  const api = new MockEnterpriseApi()
  const remove = vi.spyOn(api, 'deleteGroup')
  const wrapper = await mountGroups(api)
  const group = wrapper.get('[aria-expanded=false]')
  await group.trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Delete group')!.trigger('click')
  expect(wrapper.text()).toContain('Confirm delete Engineering')
  await group.trigger('click')
  await group.trigger('click')
  expect(wrapper.text()).not.toContain('Confirm delete Engineering')
  expect(remove).not.toHaveBeenCalled()
  wrapper.unmount()
})

it('keeps the latest directory and unsaved budget when role refreshes overlap', async () => {
  const stale = Promise.withResolvers<{ roles: object, sessionUsd: number }>()
  const api = {
    listGroups: async () => [],
    getQuotas: vi.fn().mockResolvedValueOnce({ roles: {}, sessionUsd: 1 })
      .mockReturnValueOnce(stale.promise).mockResolvedValue({ roles: { user: { dailyUsd: 20 } }, sessionUsd: 3 }),
    setRoleQuota: vi.fn()
  }
  const wrapper = await mountGroups(api)
  const budget = wrapper.get<HTMLInputElement>('[aria-label="Budget of one session in USD"]')
  await budget.setValue('4')
  const roles = await mountGroups({ ...api, getQuotas: vi.fn().mockResolvedValueOnce({ roles: {} }).mockImplementation(api.getQuotas) }, true)
  for (const row of roles.findAll('[aria-expanded]')) {
    await row.trigger('click')
    const form = roles.get('form')
    await form.get('input').setValue('20')
    await form.trigger('submit')
    await flushPromises()
  }
  expect(api.getQuotas).toHaveBeenCalledTimes(3)
  stale.resolve({ roles: { user: { dailyUsd: 10 } }, sessionUsd: 2 })
  await flushPromises()
  await roles.get('[aria-expanded=false]').trigger('click')
  expect(roles.get<HTMLInputElement>('[aria-label="Daily limit of Member in USD"]').element.value).toBe('20')
  expect(budget.element.value).toBe('4')
  roles.unmount()
  wrapper.unmount()
})

it('locks only the current membership list and keeps a dirty quota across refresh', async () => {
  const api = new MockEnterpriseApi()
  const request = Promise.withResolvers<GroupView>()
  const change = vi.spyOn(api, 'setGroupMembers').mockReturnValueOnce(request.promise)
  const wrapper = await mountGroups(api)
  await wrapper.get('[aria-expanded=false]').trigger('click')
  const amount = wrapper.get<HTMLInputElement>('[aria-label="Daily limit of Engineering in USD"]')
  await amount.setValue('22')
  const members = wrapper.findAll('input[type=checkbox]')
  await members[0]!.trigger('change')
  expect(members[1]!.attributes('disabled')).toBeDefined()
  await members[1]!.trigger('change')
  expect(change).toHaveBeenCalledOnce()
  expect(amount.element.disabled).toBe(false)
  request.resolve((await api.listGroups())[0]!)
  await flushPromises()
  expect(members[1]!.attributes('disabled')).toBeUndefined()
  expect(amount.element.value).toBe('22')
  wrapper.unmount()
})
