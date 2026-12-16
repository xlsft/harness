// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, markRaw, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'
import SettingsComputerProfile from '~/components/settings/computer/Profile.vue'
import Chrome from '~/components/settings/computer/Chrome.vue'
import { create } from '@bufbuild/protobuf'
import { GetRealChromeResponseSchema, RevokeBrowserSiteResponseSchema, type RevokeBrowserSiteResponse } from '~/gen/harness/agent/v1/real_browser_pb'
import { useBrowserStore } from '~/stores/browser.store'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/computer/Frame.vue'
import { tt } from '~~/modules/locales/runtime'
import type { ComputerProfileVM } from '~/lib/session/types'
import UiSettingsSelect from '~~/modules/ui/components/layout/settings-select/SettingsSelect.vue'
import type { ComputerUseAppVM, ComputerUseStatusVM } from '~~/modules/rpc/runtime/types'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'

const openExternal = vi.hoisted(() => vi.fn())
const isDesktop = vi.hoisted(() => vi.fn(() => false))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop, openExternal }))
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const status: ComputerUseStatusVM = {
  enabled: false, supported: true, platform: 'macos', unavailableReason: '', permissions: [],
  activeProfileId: 'strict', profiles: [], blockEntries: [], appPath: ''
}

function connect() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  return session
}

async function setup() {
  const session = connect()
  const read = vi.fn(async () => status)
  const write = vi.fn(async (enabled: boolean) => ({ ...status, enabled }))
  const apps = vi.fn(async (): Promise<ComputerUseAppVM[]> => [])
  const apply = vi.fn(async (id: string, profile: ComputerProfileVM) => ({ ...status, activeProfileId: id, profiles: [profile] }))
  const requestComputerUsePermission = vi.fn()
  const useDeviceStore = () => ({
    requestComputerUsePermission,
    connected: true, getComputerUseStatus: read, setComputerUseEnabled: write, listComputerUseApps: apps, setComputerUseProfile: apply
  })
  for (const [name, value] of Object.entries({ computed, onBeforeUnmount, onMounted, ref, watch, tt, useDeviceStore })) vi.stubGlobal(name, value)
  const wrapper = mount(Frame, {
    global: {
      mocks: { tt },
      components: { UiSettingsToggle, UiSettingsSelect, SettingsComputerProfile },
      stubs: {
        SettingsComputerChrome: true, UiSettingsSection: { template: '<section><slot /></section>' },
        UiSettingsRow: { template: '<div><slot /></div>' }, UiSelect: true, UiButton: { template: '<button><slot /></button>' }, UiIcon: true, UiMonogram: true
      }
    }
  })
  await flushPromises()
  return { session, wrapper, requestComputerUsePermission, toggle: wrapper.get('[role="switch"]'), read, write, apps, apply }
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

it('retires a profile save and its deferred focus read when switching machines', async () => {
  const { wrapper, toggle, read, write, session } = await setup()
  const old = Promise.withResolvers<ComputerUseStatusVM>()
  write.mockReturnValueOnce(old.promise)
  await toggle.trigger('click')
  focus()
  session.transport = markRaw(new MockTransport())
  await flushPromises()
  const current = wrapper.get('[role="switch"]')
  expect(current.attributes('disabled')).toBeUndefined()
  old.resolve({ ...status, enabled: true })
  await flushPromises()
  expect(current.attributes('aria-checked')).toBe('false')
  expect(read).toHaveBeenCalledTimes(2)
  focus()
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(3)
})

function setupChrome() {
  const session = connect()
  const device = useBrowserStore()
  const read = vi.spyOn(device, 'getRealChrome').mockResolvedValue(create(GetRealChromeResponseSchema, { available: true, inUse: false, allowedSites: ['one.test', 'two.test'] }))
  const revoke = vi.spyOn(device, 'revokeBrowserSite')
  const wrapper = mount(Chrome, {
    global: {
      mocks: { tt },
      stubs: { UiSettingsSection: { template: '<section><slot /></section>' }, UiButton: { template: '<button><slot /></button>' } }
    }
  })
  return { session, wrapper, read, revoke }
}

it('locks the entire Chrome list while revoking a site and clears a failed attempt on retry', async () => {
  const { wrapper, revoke } = setupChrome()
  await flushPromises()
  const pending = Promise.withResolvers<RevokeBrowserSiteResponse>()
  revoke.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(create(RevokeBrowserSiteResponseSchema, { allowedSites: ['two.test'] }))
  await wrapper.get('button').trigger('click')
  const second = wrapper.findAll('button')[1]!
  expect(second.attributes('disabled')).toBeDefined()
  await second.trigger('click')
  expect(revoke).toHaveBeenCalledExactlyOnceWith({ site: 'one.test' })
  pending.reject(new Error('[unavailable] Try later'))
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('Try later')
  expect(wrapper.findAll('li')).toHaveLength(2)
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect(wrapper.findAll('li')).toHaveLength(1)
  expect(wrapper.text()).toContain('two.test')
})

it('keeps the replacement Chrome list when an old revocation completes', async () => {
  const { wrapper, session, read, revoke } = setupChrome()
  await flushPromises()
  const old = Promise.withResolvers<RevokeBrowserSiteResponse>()
  revoke.mockReturnValueOnce(old.promise)
  await wrapper.get('button').trigger('click')
  read.mockResolvedValueOnce(create(GetRealChromeResponseSchema, { available: true, inUse: false, allowedSites: ['new.test'] }))
  session.transport = markRaw(new MockTransport())
  await flushPromises()
  expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
  old.resolve(create(RevokeBrowserSiteResponseSchema, { allowedSites: ['two.test'] }))
  await flushPromises()
  expect(wrapper.text()).toContain('new.test')
  expect(wrapper.text()).not.toContain('two.test')
})

it('does not open system settings for a retired computer permission request', async () => {
  isDesktop.mockReturnValueOnce(true)
  const { session, wrapper, read, requestComputerUsePermission } = await setup()
  const permission = { id: 'screen_recording', name: 'Screen recording', granted: false, description: '', howToGrant: '', settingsUrl: 'settings:test' }
  const old = Promise.withResolvers<ComputerUseStatusVM>()
  requestComputerUsePermission.mockReturnValueOnce(old.promise)
  read.mockResolvedValueOnce({ ...status, permissions: [permission] })
  focus()
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Open Settings')!.trigger('click')
  expect(requestComputerUsePermission).toHaveBeenCalledWith(permission.id)
  session.transport = markRaw(new MockTransport())
  await flushPromises()
  old.resolve(status)
  await flushPromises()
  expect(openExternal).not.toHaveBeenCalled()
})

it('does not describe a failed Chrome allowlist read as an empty list', async () => {
  const { session, wrapper, read } = setupChrome()
  await flushPromises()
  read.mockRejectedValueOnce(new Error('[unavailable] Browser unavailable'))
  session.transport = markRaw(new MockTransport())
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('Browser unavailable')
  expect(wrapper.text()).not.toContain('No site is always allowed.')
})
