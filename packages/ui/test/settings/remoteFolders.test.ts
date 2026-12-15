// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Remote from '~/components/settings/hosts/Remote.vue'
import type { FolderView, MachineView, RemoteApi } from '~/lib/remote/types'
import { tt } from '~~/modules/locales/runtime'
import UiSelect from '~~/modules/ui/components/form/select/Select.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function mountSettings() {
  const machines: MachineView[] = ['laptop', 'desktop'].map(name => ({
    name, hostId: name, deviceId: name, online: true, remoteStarts: true, daemon: false, lastSeenAt: ''
  }))
  const laptop = Promise.withResolvers<FolderView[]>()
  const desktop = Promise.withResolvers<FolderView[]>()
  const folders = vi.fn<RemoteApi['folders']>().mockReturnValueOnce(laptop.promise).mockReturnValueOnce(desktop.promise)
  const remote = {
    connected: true,
    machines: async () => machines,
    folders,
    identities: async () => ({ identities: [], available: true, providers: [], telegramBot: '' }),
    myBot: async () => ({ allowed: false })
  }
  const chatDefaults = { deviceId: 'laptop', folder: '/saved' }
  for (const [key, value] of Object.entries({ computed, onMounted, reactive, ref, watch, tt })) vi.stubGlobal(key, value)
  vi.stubGlobal('useRemoteStore', () => remote)
  vi.stubGlobal('usePreferencesStore', () => ({ read: async () => ({ chatDefaults }) }))
  vi.stubGlobal('useHostsStore', () => ({ list: async () => [] }))
  vi.stubGlobal('useDeviceStore', () => ({ getDeviceSettings: async () => ({ allowRemoteStarts: true }) }))
  vi.stubGlobal('useAccess', () => ({ can: () => false, load: vi.fn() }))
  vi.stubGlobal('useSettingsModal', () => ({}))
  vi.stubGlobal('useSessionStore', () => ({}))
  const wrapper = mount(Remote, {
    global: {
      mocks: { tt },
      components: { UiSelect },
      stubs: {
        UiIcon: true, UiButton: true, UiNotice: true, UiSettingsRow: true, UiToggle: true, UiInput: true,
        SettingsMonogram: true, SettingsChatBotForm: true,
        UiSettingsSection: { template: '<section><slot /></section>' },
        UPopover: { template: '<div><slot /><slot name="content" /></div>' }
      }
    }
  })
  await flushPromises()
  const hosts = wrapper.findAll('[aria-label="Machine"] [role=option]')
  await hosts[2]!.trigger('click')
  expect(folders.mock.calls).toEqual([['laptop'], ['desktop']])
  const listing = wrapper.get('[role=listbox][aria-label="Folder"]')
  return { laptop, desktop, listing, hosts }
}

it('preserves the saved folder and shows recent folders from only the chosen device', async () => {
  const { laptop, desktop, listing } = await mountSettings()
  desktop.resolve([{ path: '/current', name: 'Current', branch: '' }])
  await flushPromises()
  laptop.resolve([{ path: '/old', name: 'Old', branch: '' }])
  await flushPromises()
  expect(listing.text()).toContain('Current')
  expect(listing.text()).not.toContain('Old')
  expect(listing.get('[aria-selected=true]').text()).toBe('/saved')
})

it('discards pending listings when switching back to automatic machine selection', async () => {
  const { laptop, desktop, listing, hosts } = await mountSettings()
  await hosts[0]!.trigger('click')
  laptop.reject(new Error('Unavailable'))
  desktop.resolve([{ path: '/current', name: 'Current', branch: '' }])
  await flushPromises()
  expect(listing.text()).not.toContain('Current')
  expect(listing.get('[aria-selected=true]').text()).toBe('/saved')
})
