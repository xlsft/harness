// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/computer/Frame.vue'
import { tt } from '~~/modules/locales/runtime'
import type { ComputerProfileVM } from '~/lib/session/types'
import UiSettingsSelect from '~~/modules/ui/components/layout/settings-select/SettingsSelect.vue'
import type { ComputerUseAppVM, ComputerUseStatusVM } from '~~/modules/rpc/runtime/types'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'

vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false }))
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const status: ComputerUseStatusVM = {
  enabled: false, supported: true, platform: 'macos', unavailableReason: '', permissions: [],
  activeProfileId: 'strict', profiles: [], blockEntries: [], appPath: ''
}

async function setup() {
  const read = vi.fn(async () => status)
  const write = vi.fn(async (enabled: boolean) => ({ ...status, enabled }))
  const apps = vi.fn(async (): Promise<ComputerUseAppVM[]> => [])
  const apply = vi.fn(async (id: string, profile: ComputerProfileVM) => ({ ...status, activeProfileId: id, profiles: [profile] }))
  const useDeviceStore = () => ({
    connected: true, getComputerUseStatus: read, setComputerUseEnabled: write, listComputerUseApps: apps, setComputerUseProfile: apply
  })
  for (const [name, value] of Object.entries({ computed, onBeforeUnmount, onMounted, ref, watch, tt, useDeviceStore })) vi.stubGlobal(name, value)
  const wrapper = mount(Frame, {
    global: {
      mocks: { tt },
      components: { UiSettingsToggle, UiSettingsSelect },
      stubs: {
        SettingsComputerChrome: true, UiSettingsSection: { template: '<section><slot /></section>' },
        UiSettingsRow: { template: '<div><slot /></div>' }, UiSelect: true, UiButton: { template: '<button><slot /></button>' }, UiIcon: true, UiMonogram: true
      }
    }
  })
  await flushPromises()
  return { wrapper, toggle: wrapper.get('[role="switch"]'), read, write, apps, apply }
}

function focus() {
  window.dispatchEvent(new Event('focus'))
}

it('ignores stale focus results and removes the listener on unmount', async () => {
  const { wrapper, toggle, read } = await setup()
  const pending = Promise.withResolvers<ComputerUseStatusVM>()
  read.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ ...status, enabled: true })
  focus()
  focus()
  await flushPromises()
  pending.resolve(status)
  await flushPromises()
  expect(toggle.attributes('aria-checked')).toBe('true')
  wrapper.unmount()
  focus()
  expect(read).toHaveBeenCalledTimes(3)
})

it('defers repeated focus reads until a single write completes', async () => {
  const { toggle, read, write } = await setup()
  const pending = Promise.withResolvers<ComputerUseStatusVM>()
  write.mockReturnValueOnce(pending.promise)
  await toggle.trigger('click')
  await toggle.trigger('click')
  expect(write).toHaveBeenCalledExactlyOnceWith(true)
  focus()
  focus()
  expect(read).toHaveBeenCalledOnce()
  read.mockResolvedValueOnce({ ...status, enabled: true })
  pending.resolve({ ...status, enabled: true })
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(toggle.attributes('aria-checked')).toBe('true')
})

it('keeps a failed save visible when a previous focus read succeeds late', async () => {
  const { wrapper, toggle, read, write } = await setup()
  const pending = Promise.withResolvers<ComputerUseStatusVM>()
  read.mockReturnValueOnce(pending.promise)
  focus()
  write.mockRejectedValueOnce(new Error('[unavailable] Try again'))
  await toggle.trigger('click')
  await flushPromises()
  pending.resolve({ ...status, enabled: true })
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('Try again')
  expect(toggle.attributes('aria-checked')).toBe('false')
})

it('refreshes permissions on Check again without a window focus event', async () => {
  const { wrapper, read } = await setup()
  const permission = { id: 'screen_recording', name: 'Screen recording', granted: false, description: '', howToGrant: '', settingsUrl: '' }
  read.mockResolvedValueOnce({ ...status, permissions: [permission] })
  focus()
  await flushPromises()
  expect(wrapper.text()).toContain('not allowed')
  read.mockResolvedValueOnce({ ...status, permissions: [{ ...permission, granted: true }] })
  await wrapper.findAll('button').find(button => button.text() === 'Check again')!.trigger('click')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(3)
  expect(wrapper.text()).not.toContain('not allowed')
})

const profile: ComputerProfileVM = {
  id: 'custom', name: 'Custom', browsers: 'read', terminals: 'click', other: 'blocked',
  apps: [{ id: 'text', name: 'Editor', tier: 'read' }], lifted: [],
  allowSecureTyping: false, allowRemoteOrigin: false, allowSystemShortcuts: false, allowSettingsEdit: false
}

it('keeps a single in-flight app list across focus checks and preserves an existing override name', async () => {
  const { wrapper, read, apps, apply } = await setup()
  const pending = Promise.withResolvers<ComputerUseAppVM[]>()
  apps.mockReturnValue(pending.promise)
  read.mockImplementation(async () => ({ ...status, activeProfileId: 'custom', profiles: [{ ...profile }] }))
  focus()
  await flushPromises()
  focus()
  await flushPromises()
  expect(apps).toHaveBeenCalledOnce()
  const editor = wrapper.findAllComponents(UiSettingsSelect).find(row => row.props('description') === 'text')!
  expect(editor.props('selectLabel')).toBe('Tier of Editor')
  editor.vm.$emit('update:modelValue', 'click')
  await flushPromises()
  expect(apply).toHaveBeenCalledExactlyOnceWith('custom', {
    ...profile, apps: [{ id: 'text', name: 'Editor', tier: 'click' }]
  })
  pending.resolve([{ id: 'text', name: 'Text editor', tier: 'read' }])
  await flushPromises()
  expect(editor.props('selectLabel')).toBe('Tier of Text editor')
  await editor.get('button').trigger('click')
  expect(apply).toHaveBeenLastCalledWith('custom', { ...profile, apps: [] })
  expect(profile.apps[0]?.tier).toBe('read')
})
