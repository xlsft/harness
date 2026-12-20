import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import { ChatAppService, type ConnectTelegramRequest, type ListAppsResponse } from '~/gen/harness/apps/v1/apps_pb'
import { useSessionClient } from '~/lib/session/client'
import type { UserView } from '~/lib/users/types'
import { useUsersStore } from './users.store'

/** Manages server chat connections and discards responses after a transport change. */
export const useChatAppsStore = defineStore('chatApps', () => {
  const { session, client } = useSessionClient()
  const directory = useUsersStore()
  let revision = 0
  const catalog = shallowRef<ListAppsResponse>()
  const users = shallowRef<UserView[]>([])
  const loading = ref<boolean>()

  const methods = {
    async load() {
      const current = ++revision
      loading.value = true
      try {
        const [result, accounts] = await Promise.all([client().rpc(ChatAppService).listApps({}), directory.list()])
        if (revision !== current) return
        catalog.value = result
        users.value = accounts.filter(user => !user.disabled)
      } catch {
        if (revision === current) catalog.value = undefined
      } finally {
        if (revision === current) loading.value = undefined
      }
    },
    async connect(request: ConnectTelegramRequest) {
      const current = ++revision
      const result = await client().rpc(ChatAppService).connectTelegram(request)
      if (current === revision && !result.webhookConflict) catalog.value = result
      return result
    },
    async disconnect(id: string) {
      const current = ++revision
      const result = await client().rpc(ChatAppService).disconnectApp({ id })
      if (current === revision) catalog.value = result
    }
  }

  watch(() => session.transport, () => {
    revision++
    catalog.value = undefined
    users.value = []
    loading.value = undefined
  }, { flush: 'sync' })

  return {
    catalog: catalog as Readonly<typeof catalog>,
    users: users as Readonly<typeof users>,
    loading: loading as Readonly<typeof loading>,
    ...methods
  }
})
