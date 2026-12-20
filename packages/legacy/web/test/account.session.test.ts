// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import Server from '~/components/account/Server.vue'
import { tt } from '~~/modules/locales/runtime'
import { create } from '@bufbuild/protobuf'
import { ServerBrandingSchema, type ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import { effectScope, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAccountSession, useAccountSwitcher } from '~/composables/account/useAccountSession'
import { recentAccounts, rememberAccount, signInServer, takeAutoSignIn } from '~/lib/account/recent'

const bridge = vi.hoisted(() => ({
  logout: vi.fn(), machineConfig: vi.fn(), isDesktop: vi.fn(), openExternal: vi.fn()
}))
vi.mock('~~/modules/platform/desktop', () => bridge)
vi.mock('~/stores/branding.store', () => ({ useBrandingStore: () => branding }))
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => session }))
vi.mock('~/stores/account.store', () => ({ useAccountStore: () => ({ profile: { name: 'A' } }) }))

const branding = reactive<{ identity?: ServerBranding }>({})
const session = reactive({ account: { server: '', name: 'Original' }, userEmail: 'a@example.org' })
const reload = vi.fn()
const open = ref(false)
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  open.value = false
  branding.identity = undefined
  session.account.server = 'https://one.example.org:3000/path'
  bridge.isDesktop.mockReturnValue(true)
  bridge.machineConfig.mockResolvedValue({ serverUrl: '' })
  vi.stubGlobal('window', { location: { reload } })
  scope = effectScope()
})

afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  localStorage.clear()
})

it('shares the reactive host label and reloads only after a successful logout', async () => {
  const profile = scope.run(useAccountSession)!
  expect(profile.host.value).toBe('one.example.org:3000')
  session.account.server = 'bare.example.org'
  expect(profile.host.value).toBe('bare.example.org')
  bridge.logout.mockRejectedValueOnce(new Error('offline'))
  await expect(profile.signOut()).rejects.toThrow('offline')
  expect(reload).not.toHaveBeenCalled()
  await profile.signOut()
  expect(reload).toHaveBeenCalledTimes(1)
})

it('opens the active server without using device history or policy on web', async () => {
  bridge.isDesktop.mockReturnValue(false)
  const menu = scope.run(() => useAccountSwitcher(open))!
  open.value = true
  await nextTick()
  await menu.openServer()
  expect(open.value).toBe(false)
  expect(bridge.openExternal).toHaveBeenCalledWith(session.account.server)
  expect(bridge.machineConfig).not.toHaveBeenCalled()
  expect(recentAccounts()).toEqual([])
})

it('ignores a late machine policy after reopening the menu', async () => {
  const pending = Promise.withResolvers<{ serverUrl: string }>()
  bridge.machineConfig.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ serverUrl: 'managed' })
  const menu = scope.run(() => useAccountSwitcher(open))!
  open.value = true
  await nextTick()
  expect(menu.choices.value).toMatchObject([{ name: 'A', current: true, host: 'one.example.org:3000' }])
  open.value = false
  await nextTick()
  open.value = true
  await nextTick()
  pending.resolve({ serverUrl: '' })
  await pending.promise
  expect(menu.managed.value).toBe(true)
})

it('remembers only the first destination while logout is in flight and permits retry on failure', async () => {
  const menu = scope.run(() => useAccountSwitcher(open))!
  const pending = Promise.withResolvers<null>()
  bridge.logout.mockReturnValueOnce(pending.promise)
  signInServer.remember('https://original.example.org')
  const switching = menu.switchTo(' two.example.org/// ')
  await menu.switchTo('ignored.example.org')
  expect(signInServer.read()).toBe('https://two.example.org')
  expect(bridge.logout).toHaveBeenCalledTimes(1)
  pending.reject(new Error('offline'))
  await switching
  expect(menu.state.value.error).toBe('offline')
  expect(reload).not.toHaveBeenCalled()
  expect(takeAutoSignIn()).toBe(false)
  expect(signInServer.read()).toBe('https://two.example.org')
  await menu.switchTo('retry.example.org')
  expect(signInServer.read()).toBe('https://retry.example.org')
  expect(takeAutoSignIn()).toBe(true)
  expect(reload).toHaveBeenCalledTimes(1)
})

it('disconnects a browser tab without signing the device out', async () => {
  bridge.isDesktop.mockReturnValue(false)
  const removeItem = vi.fn()
  vi.stubGlobal('window', { location: { reload }, sessionStorage: { removeItem } })
  await scope.run(useAccountSession)!.disconnect()
  expect(removeItem).toHaveBeenCalledTimes(2)
  expect(bridge.logout).not.toHaveBeenCalled()
  expect(reload).toHaveBeenCalledOnce()
})

it('shares the alias across accounts on one server without changing connection targets', async () => {
  const server = session.account.server
  rememberAccount({ server: 'https://two.example.org', name: 'A', email: session.userEmail, alias: 'Other' })
  rememberAccount({ server, email: 'b@example.org', name: 'B', alias: 'Previous' })
  const menu = scope.run(() => useAccountSwitcher(open))!
  open.value = true
  await nextTick()
  expect(menu.host.value).toBe('Previous')
  expect(menu.choices.value.map(item => item.alias)).toEqual(['Previous', 'Previous', 'Other'])
  branding.identity = create(ServerBrandingSchema, { name: 'Studio' })
  await nextTick()
  expect(menu.host.value).toBe('Studio')
  expect(menu.choices.value.map(item => item.alias)).toEqual(['Studio', 'Studio', 'Other'])
  await menu.openServer()
  expect(bridge.openExternal).toHaveBeenCalledWith(server)
  branding.identity = create(ServerBrandingSchema)
  await nextTick()
  expect(menu.host.value).toBe('one.example.org:3000')
  expect(recentAccounts().map(item => item.alias)).toEqual(['', '', 'Other'])
})

it('renders the server alias and email instead of the URL in the account picker', async () => {
  vi.unstubAllGlobals()
  branding.identity = create(ServerBrandingSchema, { name: 'Studio' })
  const wrapper = mount(Server, {
    global: {
      mocks: { tt },
      stubs: {
        UiMenu: { template: '<div><button @click="$emit(\'update:open\', true)">Open</button><slot /></div>' },
        UiMenuItem: true, UiAvatar: true, UiIcon: true, UiIconButton: true
      }
    }
  })
  await wrapper.get('button').trigger('click')
  const item = wrapper.get('[role=menuitemradio]')
  expect(item.text()).toContain('Studio')
  expect(item.text()).toContain(session.userEmail)
  expect(wrapper.text()).not.toContain('one.example.org')
  branding.identity = create(ServerBrandingSchema, { name: 'Office' })
  await nextTick()
  expect(item.text()).toContain('Office')
  wrapper.unmount()
})
