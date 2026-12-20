// @vitest-environment happy-dom
import { flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { mountProviderCard } from './providerCard'
import type { ProviderLimitsView } from '~/lib/limits/types'

const limits: ProviderLimitsView = {
  providerId: 'one', providerName: 'One', scope: 'personal', billing: 'metered',
  windows: [], windowsUpdatedAt: '', balanceEntry: true
}

afterEach(() => vi.unstubAllGlobals())

it('dates a zero estimate at local midnight and clears it without sending the date again', async () => {
  const { wrapper, limitsStore: store, click, provider } = mountProviderCard(vi.fn().mockResolvedValue(limits))
  await flushPromises()
  expect(store.readProvider).toHaveBeenCalledWith(provider.id)
  await click('Balance')
  await wrapper.get('form').trigger('submit')
  expect(store.setBalanceEstimate).not.toHaveBeenCalled()
  await wrapper.get('[inputmode=decimal]').setValue('0')
  await wrapper.get('[type=date]').setValue('2024-06-01')
  store.setBalanceEstimate.mockResolvedValueOnce({
    ...limits, balance: { balance: -2, estimated: true, currency: 'USD', label: 'credit', updatedAt: '', source: 'estimate' }
  })
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.setBalanceEstimate).toHaveBeenCalledWith(provider.id, 0, new Date(2024, 5, 1).toISOString())
  await click('Balance ~$0.00')
  expect(wrapper.get<HTMLInputElement>('[inputmode=decimal]').element.value).toBe('0')
  await wrapper.get('[type=date]').setValue('2024-06-02')
  store.setBalanceEstimate.mockResolvedValueOnce(limits)
  await click('Clear')
  await flushPromises()
  expect(store.setBalanceEstimate).toHaveBeenLastCalledWith(provider.id, undefined, undefined)
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})

it('keeps failed drafts for retry and prevents overlapping submits', async () => {
  const { wrapper, limitsStore: store, click, provider } = mountProviderCard(vi.fn().mockResolvedValue(limits))
  await flushPromises()
  await click('Balance')
  const pending = Promise.withResolvers<ProviderLimitsView>()
  store.setBalanceEstimate.mockReturnValueOnce(pending.promise)
  await wrapper.get('[inputmode=decimal]').setValue('12.50')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(store.setBalanceEstimate.mock.calls).toEqual([[provider.id, 12.5, undefined]])
  pending.reject(new Error('[invalid_argument] Try again'))
  await flushPromises()
  expect(wrapper.emitted('error')).toEqual([['Try again']])
  expect(wrapper.get<HTMLInputElement>('[inputmode=decimal]').element.value).toBe('12.50')
  store.setBalanceEstimate.mockResolvedValueOnce(limits)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})

it('ignores old server permissions and discards drafts when edit access is lost', async () => {
  const pending = Promise.withResolvers<ProviderLimitsView>()
  const { wrapper, limitsStore: store, click, connection, provider } = mountProviderCard(vi.fn().mockResolvedValue(pending.promise))
  store.readProvider.mockResolvedValueOnce({ ...limits, balanceEntry: false })
  connection.version++
  await flushPromises()
  pending.resolve(limits)
  await flushPromises()
  expect(wrapper.text()).not.toContain('Balance')
  connection.version++
  await flushPromises()
  await click('Balance')
  await wrapper.setProps({ provider: { ...provider, editable: false } })
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})

it('keeps the new draft intact when a previous connection finishes saving', async () => {
  const { wrapper, limitsStore, click, connection } = mountProviderCard(vi.fn().mockResolvedValue(limits))
  await flushPromises()
  await click('Balance')
  const pending = Promise.withResolvers<ProviderLimitsView>()
  limitsStore.setBalanceEstimate.mockReturnValueOnce(pending.promise)
  await wrapper.get('[inputmode=decimal]').setValue('10')
  await wrapper.get('form').trigger('submit')
  connection.version++
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  await click('Balance')
  await wrapper.get('[inputmode=decimal]').setValue('20')
  pending.resolve({ ...limits, balanceEntry: false })
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>('[inputmode=decimal]').element.value).toBe('20')
  wrapper.unmount()
})

it('accepts decimal commas and clears an existing estimate on empty input', async () => {
  const { wrapper, limitsStore: store, click, provider } = mountProviderCard(vi.fn().mockResolvedValue(limits))
  await flushPromises()
  await click('Balance')
  for (const invalid of ['-1', 'Infinity', '2e8', 'word', '12,2.1', '9'.repeat(400)]) {
    await wrapper.get('[inputmode=decimal]').setValue(invalid)
    await wrapper.get('form').trigger('submit')
    expect(store.setBalanceEstimate).not.toHaveBeenCalled()
    expect(wrapper.find('[role=alert]').exists()).toBe(true)
  }
  store.setBalanceEstimate.mockResolvedValueOnce({ ...limits, balance: { balance: 12.5, estimated: true } })
  await wrapper.get('[inputmode=decimal]').setValue('12,50')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(store.setBalanceEstimate).toHaveBeenCalledWith(provider.id, 12.5, undefined)
  await click('Balance ~$12.50')
  await wrapper.get('[inputmode=decimal]').setValue('')
  store.setBalanceEstimate.mockResolvedValueOnce(limits)
  await wrapper.get('form').trigger('submit')
  expect(store.setBalanceEstimate).toHaveBeenLastCalledWith(provider.id, undefined, undefined)
})
