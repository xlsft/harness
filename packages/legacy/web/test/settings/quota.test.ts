// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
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

async function mountGroups(api: object) {
  const useRoles = () => ({ roles: ref([{ id: 'user' }, { id: 'admin' }]), label: (id: string) => id === 'user' ? 'Member' : 'Admin', load: vi.fn() })
  const useAccess = () => ({ can: (permission: string) => permission === 'quotas.write' || permission === 'directory.write' })
  for (const [name, value] of Object.entries({ computed, onMounted, ref, watch, tt, useAccess, useRoles, useEnterpriseStore: () => api })) vi.stubGlobal(name, value)
  const wrapper = mount(Groups, {
    props: { users: await new MockUsersApi().list() },
    global: {
      mocks: { tt },
      components: { UiInput, UiButton, UiDisclosureRow, UiNotice, SettingsUsersQuota },
      stubs: { UiSettingsSection: { template: '<section><slot /></section>' }, UiIcon: true }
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
  const daily = wrapper.get<HTMLInputElement>('[aria-label="Daily limit of Member in USD"]')
  const monthly = wrapper.get<HTMLInputElement>('[aria-label="Monthly limit of Member in USD"]')
  const budget = wrapper.get<HTMLInputElement>('[aria-label="Budget of one session in USD"]')
  expect(daily.element.value).toBe('10')
  expect(budget.element.value).toBe('0')
  const [roleForm, adminForm, budgetForm] = wrapper.findAll('form')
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
  await adminForm!.get('input').setValue('12')
  await adminForm!.trigger('submit')
  await flushPromises()
  expect(wrapper.text()).toContain('Quota rejected')
  expect(adminForm!.get<HTMLInputElement>('input').element.value).toBe('12')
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
  for (const form of wrapper.findAll('form').slice(0, 2)) {
    await form.get('input').setValue('20')
    await form.trigger('submit')
    await flushPromises()
  }
  expect(api.getQuotas).toHaveBeenCalledTimes(3)
  stale.resolve({ roles: { user: { dailyUsd: 10 } }, sessionUsd: 2 })
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>('[aria-label="Daily limit of Member in USD"]').element.value).toBe('20')
  expect(budget.element.value).toBe('4')
  wrapper.unmount()
})
