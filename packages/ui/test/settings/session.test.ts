// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, markRaw, onMounted, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/sessions/Frame.vue'
import Sandbox from '~/components/settings/sessions/Sandbox.vue'
import Hooks from '~/components/settings/sessions/Hooks.vue'
import { useDeviceStore } from '~/stores/device.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import UiSettingsRow from '../../modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiSettingsSection from '../../modules/ui/components/layout/settings-section/SettingsSection.vue'
import UiSettingsToggle from '../../modules/ui/components/layout/settings-toggle/SettingsToggle.vue'

const components = { UiSettingsSection, UiSettingsRow, UiSettingsToggle }
let wrapper: VueWrapper | undefined

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().transport = markRaw(new MockTransport({ tick: 0 }))
  for (const [name, fn] of Object.entries({ ref, computed, onMounted, useDeviceStore, usePreferencesStore, useSessionStore, tt })) vi.stubGlobal(name, fn)
})

afterEach(() => {
  wrapper?.unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('routes browser and device switches to their own settings', async () => {
  const save = vi.fn()
  vi.stubGlobal('useSessionDefaults', () => ({ prefs: ref({}), save }))
  const session = useSessionStore()
  const update = vi.spyOn(session, 'updateDeviceSettings').mockResolvedValue(undefined)
  const notifications = session.deviceSettings.notifications
  wrapper = mount(Frame, {
    global: {
      components, mocks: { tt },
      stubs: {
        SettingsPolicyNotice: true, SettingsSessionsModes: true, SettingsSessionsCompaction: true,
        SettingsSessionsTools: true, SettingsSessionsPullRequests: true, SettingsSessionsAgents: true
      }
    }
  })
  expect(wrapper.find('section[aria-label="Set by your administrator"]').exists()).toBe(false)
  const defaults = wrapper.get('section[aria-label="New sessions"]')
  await defaults.get('[aria-label="Worktree by default"]').trigger('click')
  expect(save).toHaveBeenCalledWith('worktree', true)
  expect(update).not.toHaveBeenCalled()
  await defaults.get('[aria-label="Notifications"]').trigger('click')
  expect(update).toHaveBeenCalledWith({ notifications: !notifications })
  expect(save).toHaveBeenCalledTimes(1)
})

it('keeps hook details and refreshes device trust in the matching row', async () => {
  wrapper = mount(Hooks, {
    global: {
      components, mocks: { tt },
      stubs: { UiNotice: true, UiButton: { template: '<button><slot /></button>' } }
    }
  })
  await flushPromises()
  const rows = wrapper.findAll('ul > li')
  expect(rows[0]!.text()).toContain('PostToolUse · Edit|Write')
  expect(rows[0]!.get('code').text()).toBe('pnpm lint --fix')
  expect(rows[1]!.text()).toContain('Not trusted here')
  await rows[1]!.get('button').trigger('click')
  await flushPromises()
  expect(rows[1]!.text()).toContain('Runs')
  expect(rows[1]!.find('button').exists()).toBe(false)
  expect(rows[2]!.text()).toContain('Does not run')
})

it('keeps policy-controlled sandbox switches locked while saving an independent switch', async () => {
  const device = useDeviceStore()
  const status = await device.getSandboxStatus()
  vi.spyOn(device, 'getSandboxStatus').mockResolvedValue({ ...status, requiredByPolicy: true, outsideRefusedByPolicy: true })
  wrapper = mount(Sandbox, { global: { components, mocks: { tt }, stubs: { UiNotice: true } } })
  await flushPromises()
  expect(wrapper.get('[aria-label="Run commands in the sandbox"]').attributes('disabled')).toBeDefined()
  expect(wrapper.get('[aria-label="Run outside the sandbox without a special prompt"]').attributes('disabled')).toBeDefined()
  expect(wrapper.text()).toContain('Required by your administrator.')
  await wrapper.get('[aria-label="Allow localhost"]').trigger('click')
  await flushPromises()
  expect((await usePreferencesStore().read()).sandbox.allowLocalhost).toBe(false)
})
