// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Agents from '~/components/settings/sessions/Agents.vue'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiSettingsRow from '~~/modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiSettingsSection from '~~/modules/ui/components/layout/settings-section/SettingsSection.vue'

afterEach(() => vi.unstubAllGlobals())

it('keeps the agent limits together, preserves fractional budgets and restores a refused batch', async () => {
  const client = new MockTransport()
  const update = vi.fn(client.updateUserPreferences.bind(client))
  const preferences = { connected: true, read: () => client.getUserPreferences(), update }
  for (const [name, value] of Object.entries({ usePreferencesStore: () => preferences, tt, ref, onMounted })) vi.stubGlobal(name, value)
  const wrapper = mount(Agents, {
    global: { mocks: { tt }, components: { UiInput, UiNotice, UiSettingsRow, UiSettingsSection }, stubs: { UiIcon: true } }
  })
  await flushPromises()
  const budget = wrapper.get<HTMLInputElement>('#best-of-n-budget')
  await budget.setValue('2.5')
  await flushPromises()
  expect(update).toHaveBeenCalledWith({ subagentMaxDepth: 2, subagentMaxRunning: 8, workflowMaxAgents: 30, bestOfNParallel: 5, bestOfNBudgetUsd: 2.5 })
  const depth = wrapper.get<HTMLInputElement>('#subagent-max-depth')
  await depth.setValue('6')
  await flushPromises()
  expect(depth.element.value).toBe('2')
  expect(budget.element.value).toBe('2.5')
  expect(wrapper.get('[role=alert]').text()).toContain('nesting depth')
  wrapper.unmount()
})
