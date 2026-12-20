import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import { ChatAppService, type ConnectTelegramRequest, type ListAppsResponse, type ConnectTelegramResponse, type UpdateTelegramResponse, type DisconnectAppResponse } from '~/gen/harness/apps/v1/apps_pb'
import { useSessionClient } from '~/lib/session/client'
import type { UserView } from '~/lib/users/types'
import type { GroupView } from '~/lib/enterprise/types'
import { useUsersStore } from './users.store'

/** Manages server chat connections and discards responses after a transport change. */
export const useChatAppsStore = defineStore('chatApps', () => {
  const { session, client } = useSessionClient()
  const accounts = useUsersStore()
  let revision = 0
  const catalog = shallowRef<ListAppsResponse | ConnectTelegramResponse | UpdateTelegramResponse | DisconnectAppResponse>()
  const users = shallowRef<UserView[]>([])
  const groups = shallowRef<GroupView[]>([])
  const loading = ref<boolean>()

  const methods = {
    async load() {
      const current = ++revision
      loading.value = true
      try {
        const [result, people, teams] = await Promise.all([
          client().rpc(ChatAppService).listApps({}), accounts.list(), client().enterprise().listGroups()
        ])
        if (revision !== current) return
        catalog.value = result
        users.value = people.filter(user => !user.disabled)
        groups.value = teams
      } catch {
        if (revision === current) catalog.value = undefined
      } finally {
        if (revision === current) loading.value = undefined
      }
    },
    async connect(request: ConnectTelegramRequest) {
      const current = ++revision
      const service = client().rpc(ChatAppService)
      const result = await service.connectTelegram(request)
      if (current === revision && !result.webhookConflict) catalog.value = result
      return result
    },
    async update(id: string, settings: ConnectTelegramRequest) {
      const current = ++revision
      const service = client().rpc(ChatAppService)
      const result = await service.updateTelegram({ id, settings })
      if (current === revision && !result.webhookConflict) catalog.value = result
      return result
    },
    async disconnect(id: string) {
      const current = ++revision
      const service = client().rpc(ChatAppService)
      const result = await service.disconnectApp({ id })
      if (current === revision) catalog.value = result
    }
  }

  watch(() => session.transport, () => {
    revision++
    catalog.value = undefined
    users.value = []
    groups.value = []
    loading.value = undefined
  }, { flush: 'sync' })

  return {
    catalog: catalog as Readonly<typeof catalog>,
    groups: groups as Readonly<typeof groups>,
    users: users as Readonly<typeof users>,
    loading: loading as Readonly<typeof loading>,
    ...methods
  }
})
