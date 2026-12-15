// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Usage from '~/components/settings/account/Usage.vue'
import { MockUsageApi } from '~/lib/usage/mock'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

it('keeps the newest range when older usage reads finish or fail late', async () => {
  const report = await new MockUsageApi(true).getMyUsage()
  const old = Promise.withResolvers<typeof report>()
  const failed = Promise.withResolvers<typeof report>()
  const getMyUsage = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(failed.promise)
    .mockResolvedValue({ ...report, totals: { ...report.totals, requests: 987 } })
  const globals = {
    tt, ref, watch, computed, onMounted,
    useAccountStore: () => ({}),
    useEnterpriseStore: () => ({ connected: true }),
    useUsageStore: () => ({ getMyUsage }),
    useAccess: () => ({ load: async () => {}, can: () => false })
  }
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
  const wrapper = mount(Usage, {
    global: {
      mocks: { tt },
      stubs: { UiButton: true, UiIcon: true, UiSelect: true, SettingsAccountUsageTable: true }
    }
  })
  await flushPromises()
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
