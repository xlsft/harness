// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Groups from '~/components/settings/users/Groups.vue'
import SettingsUsersQuota from '~/components/settings/users/Quota.vue'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'

afterEach(() => vi.unstubAllGlobals())

it('uses the same blank, zero and invalid amount rules for limits and the session budget', async () => {
  const api = {
    listGroups: async () => [],
    getQuotas: async () => ({ roles: { user: { dailyUsd: 10 } }, sessionUsd: 0 }),
    setRoleQuota: vi.fn(),
    setSessionBudget: vi.fn()
  }
  const useRoles = () => ({ roles: ref([{ id: 'user' }]), label: () => 'Member', load: vi.fn() })
  const useAccess = () => ({ can: (permission: string) => permission === 'quotas.write' })
  for (const [name, value] of Object.entries({ computed, onMounted, ref, watch, tt, useAccess, useRoles, useEnterpriseStore: () => api })) vi.stubGlobal(name, value)
  const wrapper = mount(Groups, {
    props: { users: [] },
    global: {
      mocks: { tt },
      components: { UiInput, UiButton, UiNotice, SettingsUsersQuota },
      stubs: { UiSettingsSection: { template: '<section><slot /></section>' }, UiDisclosureRow: true }
    }
  })
  await flushPromises()
  const daily = wrapper.get<HTMLInputElement>('[aria-label="Daily limit of Member in USD"]')
  const monthly = wrapper.get<HTMLInputElement>('[aria-label="Monthly limit of Member in USD"]')
  const budget = wrapper.get<HTMLInputElement>('[aria-label="Budget of one session in USD"]')
  expect(daily.element.value).toBe('10')
  expect(budget.element.value).toBe('0')
  const [roleForm, budgetForm] = wrapper.findAll('form')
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
  expect(api.setSessionBudget).toHaveBeenCalledWith(undefined)
  wrapper.unmount()
})
