import { effectScope, nextTick, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useSettingsModal } from '~/composables/settings/useSettingsModal'
import { useSettingsNavigation } from '~/composables/settings/useSettingsNavigation'

afterEach(() => vi.unstubAllGlobals())

function setup(requested: string, serverOnly = false) {
  const route = reactive({ query: { settings: requested, folder: 'work' } })
  const router = { push: vi.fn(), replace: vi.fn() }
  const connection = reactive({ version: 1 })
  const web = ref(serverOnly)
  const admin = ref(false)
  const load = vi.fn().mockResolvedValue(undefined)
  const read = vi.fn().mockResolvedValue({})
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useRouter', () => router)
  vi.stubGlobal('useSettingsModal', useSettingsModal)
  vi.stubGlobal('useAccess', () => ({ can: () => admin.value, load }))
  vi.stubGlobal('useConnectionStore', () => connection)
  vi.stubGlobal('usePreferencesStore', () => ({ read }))
  const scope = effectScope()
  const menu = scope.run(() => useSettingsNavigation(() => web.value))!
  return { menu, web, admin, router, connection, load, read, scope }
}

it('keeps the requested section across permission changes and scopes search to the desktop list', () => {
  const { menu, admin, router, scope } = setup('users')
  expect(menu.section.value).toBe('appearance')
  expect(menu.options.value.some(item => item.value === 'users')).toBe(false)
  menu.query.value = 'SCIM'
  expect(menu.groups.value).toEqual([])
  admin.value = true
  expect(menu.section.value).toBe('users')
  expect(menu.groups.value.map(group => group.name)).toEqual(['server'])
  expect(menu.options.value.some(item => item.value === 'users')).toBe(true)
  expect(router.replace).not.toHaveBeenCalled()
  menu.select('roles')
  expect(router.replace).toHaveBeenCalledWith({ query: { settings: 'roles', folder: 'work' } })
  expect(router.push).not.toHaveBeenCalled()
  scope.stop()
})

it('discards pending policy summaries when switching to the server console', async () => {
  const { menu, web, read, scope } = setup('policy')
  const pending = Promise.withResolvers<unknown>()
  read.mockReturnValueOnce(pending.promise)
  await nextTick()
  expect(read).toHaveBeenCalledOnce()
  web.value = true
  await nextTick()
  pending.resolve({ managedPolicy: { active: true } })
  await nextTick()
  expect(menu.managed.value).toBeUndefined()
  expect(menu.section.value).toBe('account')
  expect(read).toHaveBeenCalledOnce()
  read.mockResolvedValueOnce({ managedPolicy: { active: true } })
  web.value = false
  await nextTick()
  await nextTick()
  expect(menu.section.value).toBe('policy')
  scope.stop()
})

it('stops loading client preferences when settings close during access discovery', async () => {
  const { scope, read } = setup('sessions')
  scope.stop()
  await nextTick()
  expect(read).not.toHaveBeenCalled()
})

it('does not read client preferences in web settings even after reconnect', async () => {
  const { connection, read, load, menu, scope } = setup('appearance', true)
  await nextTick()
  connection.version++
  await nextTick()
  expect(menu.section.value).toBe('appearance')
  expect(load).toHaveBeenCalledTimes(2)
  expect(read).not.toHaveBeenCalled()
  scope.stop()
})
