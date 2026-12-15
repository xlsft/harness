// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Usage from '~/components/settings/account/Usage.vue'
import { MockUsageApi } from '~/lib/usage/mock'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function setup(getMyUsage: () => Promise<unknown>, getUsage?: () => Promise<unknown>, load = async () => {}) {
  const globals = {
    tt, ref, watch, computed, onMounted,
    useAccountStore: () => ({}),
    useEnterpriseStore: () => ({ connected: true }),
    useUsageStore: () => ({ getMyUsage, getUsage }),
    useAccess: () => ({ load, can: () => !!getUsage })
  }
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
  const wrapper = mount(Usage, {
    global: {
      mocks: { tt },
      stubs: { UiButton: true, UiIcon: true, UiSelect: { name: 'UiSelect', props: ['options'], template: '<ui-select-stub />' }, SettingsAccountUsageTable: true }
    }
  })
  await flushPromises()
  return wrapper
}

it('keeps the newest range when older usage reads finish or fail late', async () => {
  const report = await new MockUsageApi(true).getMyUsage()
  const old = Promise.withResolvers<typeof report>()
  const failed = Promise.withResolvers<typeof report>()
  const getMyUsage = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(failed.promise)
    .mockResolvedValue({ ...report, totals: { ...report.totals, requests: 987 } })
  const wrapper = await setup(getMyUsage)
  const range = wrapper.getComponent('ui-select-stub')
  range.vm.$emit('update:modelValue', '7')
  await nextTick()
  range.vm.$emit('update:modelValue', '1')
  await flushPromises()
  expect(getMyUsage).toHaveBeenCalledTimes(3)
  expect(wrapper.text()).toContain('Requests987')
  old.resolve(report)
  failed.reject(new Error('obsolete range'))
  await flushPromises()
  expect(wrapper.text()).toContain('Requests987')
  expect(wrapper.text()).not.toContain('obsolete range')
  wrapper.unmount()
})

it('keeps a more recent Everyone list when the initial picker read arrives late', async () => {
  const api = new MockUsageApi(true)
  const result = await api.getUsage()
  const picker = Promise.withResolvers<typeof result>()
  const getUsage = vi.fn().mockReturnValueOnce(picker.promise).mockResolvedValue({ ...result, users: [] })
  const wrapper = await setup(() => api.getMyUsage(), getUsage)
  const scope = wrapper.findAllComponents({ name: 'UiSelect' })[1]!
  scope.vm.$emit('update:modelValue', 'all')
  await flushPromises()
  expect(getUsage).toHaveBeenCalledTimes(2)
  picker.resolve(result)
  await flushPromises()
  expect(scope.props('options')).toHaveLength(2)
  wrapper.unmount()
})

it('shares an in-flight 90-day Everyone read with the user picker', async () => {
  const api = new MockUsageApi(true)
  const result = await api.getUsage()
  const picker = Promise.withResolvers<typeof result>()
  const getUsage = vi.fn(() => picker.promise)
  const wrapper = await setup(() => api.getMyUsage(), getUsage)
  const [range, scope] = wrapper.findAllComponents({ name: 'UiSelect' })
  range!.vm.$emit('update:modelValue', '90')
  scope!.vm.$emit('update:modelValue', 'all')
  await flushPromises()
  picker.resolve(result)
  await flushPromises()
  expect(getUsage).toHaveBeenCalledOnce()
  expect(scope!.props('options')).toHaveLength(2 + result.users.length)
  wrapper.unmount()
})

it('does not start a picker read after leaving the report', async () => {
  const api = new MockUsageApi(true)
  const report = Promise.withResolvers<Awaited<ReturnType<typeof api.getMyUsage>>>()
  const getUsage = vi.fn(() => api.getUsage())
  const wrapper = await setup(() => report.promise, getUsage)
  wrapper.unmount()
  report.resolve(await api.getMyUsage())
  await flushPromises()
  expect(getUsage).not.toHaveBeenCalled()
})

it('reads only the latest filters once when permissions arrive after range changes', async () => {
  const access = Promise.withResolvers<undefined>()
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now)
  const api = new MockUsageApi(true)
  const getMyUsage = vi.fn(() => api.getMyUsage())
  const wrapper = await setup(getMyUsage, undefined, () => access.promise)
  wrapper.getComponent('ui-select-stub').vm.$emit('update:modelValue', '7')
  await flushPromises()
  access.resolve(undefined)
  await flushPromises()
  expect(getMyUsage).toHaveBeenCalledExactlyOnceWith({ from: new Date(now - 7 * 86_400_000).toISOString() })
  wrapper.unmount()
})
