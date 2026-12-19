// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Usage from '~/components/settings/account/Usage.vue'
import { MockUsageApi } from '~~/test/fixtures/settings/usage'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import { downloadCsv } from '~~/modules/platform/download'
import { tt } from '~~/modules/locales/runtime'

vi.mock('~~/modules/platform/download', () => ({ downloadCsv: vi.fn() }))

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function setup(getMyUsage: () => Promise<unknown>, getUsage?: () => Promise<unknown>, load = async () => {}, exportUsage = vi.fn(),
  account = { profile: { id: 'self' }, load: async () => {} }, connection = { version: 1 }) {
  const globals = {
    tt, ref, watch, computed, onMounted,
    useAccountStore: () => account,
    useConnectionStore: () => connection,
    useEnterpriseStore: () => ({ connected: true, exportUsage }),
    useUsageStore: () => ({ getMyUsage, getUsage }),
    useAccess: () => ({ load, can: () => !!getUsage })
  }
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
  const wrapper = mount(Usage, {
    global: {
      mocks: { tt },
      components: { UiNotice },
      stubs: {
        UiButton: { template: '<button><slot /></button>' }, UiIcon: true,
        UiSelect: { name: 'UiSelect', props: ['options'], template: '<ui-select-stub />' },
        SettingsAccountUsageTable: true
      }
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

it('keeps the full picker directory when a shorter Everyone report has no activity', async () => {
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
  expect(scope.props('options')).toHaveLength(2 + result.users.length)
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

it('joins the original in-flight report when returning to its filters and releases it on completion', async () => {
  const api = new MockUsageApi(true)
  const first = Promise.withResolvers<Awaited<ReturnType<typeof api.getMyUsage>>>()
  const read = vi.fn(() => api.getMyUsage()).mockReturnValueOnce(first.promise)
  const wrapper = await setup(read)
  const range = wrapper.getComponent('ui-select-stub')
  range.vm.$emit('update:modelValue', '7')
  await flushPromises()
  range.vm.$emit('update:modelValue', '30')
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
  first.resolve(await api.getMyUsage())
  await flushPromises()
  range.vm.$emit('update:modelValue', '7')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(3)
  wrapper.unmount()
})

it('keeps a report failure visible when an independent CSV export finishes', async () => {
  const pending = Promise.withResolvers<{ csv: Uint8Array, rows: number, truncated: boolean }>()
  const exportUsage = vi.fn(() => pending.promise)
  const wrapper = await setup(vi.fn().mockRejectedValue(new Error('[unavailable] Report offline')), undefined, undefined, exportUsage)
  const button = wrapper.get('button')
  await Promise.all([button.trigger('click'), button.trigger('click')])
  expect(exportUsage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: 'self' }))
  const csv = new Uint8Array([1])
  pending.resolve({ csv, rows: 1, truncated: false })
  await flushPromises()
  expect(downloadCsv).toHaveBeenCalledExactlyOnceWith('harness-usage.csv', csv)
  expect(wrapper.text()).toContain('Report offline')
  wrapper.unmount()
})

it('does not immediately repeat a failed 90-day Everyone request for the same picker', async () => {
  const api = new MockUsageApi(true)
  const read = vi.fn().mockRejectedValue(new Error('[unavailable] Directory offline'))
  const wrapper = await setup(() => api.getMyUsage(), read)
  expect(read).toHaveBeenCalledOnce()
  const [range, scope] = wrapper.findAllComponents({ name: 'UiSelect' })
  range!.vm.$emit('update:modelValue', '90')
  scope!.vm.$emit('update:modelValue', 'all')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(wrapper.text()).toContain('Directory offline')
  wrapper.unmount()
})

it('retains a failed export notice across report refreshes and replaces it on retry', async () => {
  const api = new MockUsageApi(true)
  const exportUsage = vi.fn().mockRejectedValueOnce(new Error('[internal] Export unavailable'))
    .mockResolvedValueOnce({ csv: new Uint8Array(), rows: 25, truncated: true })
  const wrapper = await setup(() => api.getMyUsage(), undefined, undefined, exportUsage)
  const button = wrapper.get('button')
  await button.trigger('click')
  await flushPromises()
  wrapper.getComponent('ui-select-stub').vm.$emit('update:modelValue', '7')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Export unavailable')
  await button.trigger('click')
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.get('[role=status]').text()).toContain('newest 25 records')
  wrapper.unmount()
})

it('never broadens Only me when identity is missing and reuses a verified profile on retry', async () => {
  const account = { profile: { id: '' }, load: vi.fn() }
  const api = new MockUsageApi(true)
  const exportUsage = vi.fn().mockResolvedValue({ csv: new Uint8Array() })
  const wrapper = await setup(() => api.getMyUsage(), undefined, undefined, exportUsage, account)
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(exportUsage).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('Could not verify your account')
  account.profile.id = 'verified'
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(account.load).toHaveBeenCalledOnce()
  expect(exportUsage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: 'verified' }))
  wrapper.unmount()
})

it('drops exports when the connection changes before dispatch or download', async () => {
  const connection = { version: 1 }
  const api = new MockUsageApi(true)
  const account = { profile: { id: '' }, load: async () => {
    connection.version++
    account.profile.id = 'next'
  } }
  const exportUsage = vi.fn(async () => {
    connection.version++
    return { csv: new Uint8Array() }
  })
  const wrapper = await setup(() => api.getMyUsage(), undefined, undefined, exportUsage, account, connection)
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(exportUsage).not.toHaveBeenCalled()
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(exportUsage).toHaveBeenCalledOnce()
  expect(downloadCsv).not.toHaveBeenCalled()
  wrapper.unmount()
})
