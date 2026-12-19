// @vitest-environment happy-dom
import { effectScope, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAccountSession, useAccountSwitcher } from '~/composables/account/useAccountSession'
import { recentAccounts, signInServer, takeAutoSignIn } from '~/lib/account/recent'

const bridge = vi.hoisted(() => ({
  logout: vi.fn(), machineConfig: vi.fn(), isDesktop: vi.fn(), openExternal: vi.fn()
}))
vi.mock('~~/modules/platform/desktop', () => bridge)
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => session }))
vi.mock('~/stores/account.store', () => ({ useAccountStore: () => ({ profile: { name: 'A' } }) }))

const session = reactive({ account: { server: '', name: 'Original' }, userEmail: 'a@example.org' })
const reload = vi.fn()
const open = ref(false)
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  open.value = false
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
  expect(signInServer.read()).toBe('https://original.example.org')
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
