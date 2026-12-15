// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/computer/Frame.vue'
import { tt } from '~~/modules/locales/runtime'
import type { ComputerUseStatusVM } from '~~/modules/rpc/runtime/types'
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
  const useDeviceStore = () => ({ connected: true, getComputerUseStatus: read, setComputerUseEnabled: write })
  for (const [name, value] of Object.entries({ computed, onBeforeUnmount, onMounted, ref, watch, tt, useDeviceStore })) vi.stubGlobal(name, value)
  const wrapper = mount(Frame, {
    global: {
      mocks: { tt },
      components: { UiSettingsToggle },
      stubs: {
        SettingsComputerChrome: true, UiSettingsSection: { template: '<section><slot /></section>' },
        UiSettingsSelect: true, UiSettingsRow: { template: '<div><slot /></div>' }, UiSelect: true, UiButton: { template: '<button><slot /></button>' }, UiIcon: true, UiMonogram: true
      }
    }
  })
  await flushPromises()
  return { wrapper, toggle: wrapper.get('[role="switch"]'), read, write }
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
