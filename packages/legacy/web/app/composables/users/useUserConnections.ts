import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { ListUserSessionsResponse, UserProvider } from '~/gen/harness/auth/v1/admin_pb'
import { useUsersStore } from '~/stores/users.store'

/**
 * Keep the expanded account's devices and providers together until it changes or closes.
 * @param account Current directory selection and disabled status.
 * @returns Connection details, request state and operations for this account.
 */
export function useUserConnections(account: Readonly<{ userId: string, disabled: boolean }>) {
  const users = useUsersStore()
  const { error, run } = useSettingsAction()
  const sessions = shallowRef<ListUserSessionsResponse>()
  const providers = shallowRef<UserProvider[]>([])
  const pending = ref<boolean>(false)
  let revision = 0

  async function update(action: (id: string, current: () => boolean) => Promise<void>) {
    const request = ++revision
    const current = () => request === revision
    pending.value = true
    error.value = ''
    await run(() => action(account.userId, current))
    if (current()) pending.value = false
  }

  const methods = {
    load() {
      return update(async (id, current) => {
        const details = await users.readConnections(id)
        if (!current()) return
        sessions.value = details.sessions
        providers.value = details.providers
      })
    },
    revoke(deviceId?: string) {
      if (pending.value) return
      return update(async (id, current) => {
        await users.revokeUserSessions({ userId: id, deviceId })
        if (!current()) return
        const active = await users.listUserSessions({ userId: id })
        if (current()) sessions.value = active
      })
    },
    removeProvider(providerId: string) {
      if (pending.value) return
      return update(async (id, current) => {
        await users.deleteUserProvider({ userId: id, providerId })
        if (!current()) return
        const personal = await users.listUserProviders({ userId: id })
        if (current()) providers.value = personal.providers
      })
    }
  }

  // Disabling an account also changes its active sessions.
  watch([() => account.userId, () => account.disabled], () => {
    sessions.value = undefined
    providers.value = []
    void methods.load()
  }, { immediate: true, flush: 'sync' })
  onScopeDispose(() => {
    revision++
  })

  return { sessions, providers, pending, error, ...methods }
}
