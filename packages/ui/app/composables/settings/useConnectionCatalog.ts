import { computed, onMounted, ref, watch } from 'vue'
import { useSettingsAction } from './useSettingsAction'
import { TrackerConnectionScope, type IssuesApi, type KnowledgeCapabilities, type KnowledgeConnection, type TrackerCapabilities, type TrackerConnection } from '~/lib/issues/types'

type Connection = TrackerConnection | KnowledgeConnection
type Capability = TrackerCapabilities | KnowledgeCapabilities

function groupProviders(scope: TrackerConnectionScope, offered: Capability[], connections: Connection[]) {
  const providers = new Map<string, { capability?: Capability, connections: Connection[] }>()
  for (const capability of offered) providers.set(capability.provider, { capability, connections: [] })
  for (const connection of connections) {
    if (connection.scope !== scope) continue
    // Keep existing connections visible even when the server stops offering their provider.
    const provider = providers.get(connection.provider) ?? { connections: [] }
    provider.connections.push(connection)
    providers.set(connection.provider, provider)
  }
  return Array.from(providers, ([provider, value]) => ({ provider, ...value }))
}

/**
 * @param variant Service whose connections the mounted settings section manages.
 * @returns Scoped providers, tracker sign-in choices and mutations that reload the catalog.
 */
export function useConnectionCatalog(variant: 'tracker' | 'knowledge') {
  const store = useTrackersStore()
  const users = useUsersStore()
  const { run, error } = useSettingsAction()
  const trackers = ref<Awaited<ReturnType<IssuesApi['listConnections']>>>({ connections: [], providers: [] })
  const sources = ref<Awaited<ReturnType<IssuesApi['listKnowledgeConnections']>>>()
  const isAdmin = ref<boolean>(false)
  const confirming = ref<string>()
  const knowledge = variant === 'knowledge'
  let revision = 0

  const refresh = () => load(true)

  async function load(force: boolean) {
    const request = ++revision
    await run(async () => {
      if (!store.connected) return
      if (knowledge) {
        const result = await store.listKnowledgeConnections({ force })
        if (request !== revision) return
        sources.value = result
      }
      const list = store.listConnections({ force })
      // A missing tracker catalog only disables borrowed sign-in for knowledge sources.
      const result = await (knowledge ? list.catch(() => ({ connections: [], providers: [] })) : list)
      if (request !== revision) return
      trackers.value = result
      const admin = await users.isAdmin().catch(() => false)
      if (request === revision) isAdmin.value = admin
    })
  }

  async function toggle(connection: Connection) {
    const { id, scope, provider, name, baseUrl, auth, login, oauthClientId, enabled, allowPrivateNetwork, options } = connection
    const input = { id, provider, name, baseUrl, auth, login, oauthClientId, enabled: !enabled, allowPrivateNetwork, options: { ...options } }
    const saved = await run(() => 'query' in connection
      ? store.saveKnowledgeConnection(scope, { ...input, query: connection.query, borrowConnectionId: connection.borrow?.id ?? '' })
      : store.saveConnection(scope, input))
    if (saved) await refresh()
  }

  async function remove({ id, scope }: Connection) {
    if (confirming.value !== id) {
      confirming.value = id
      return
    }
    const deleted = await run(() => knowledge ? store.deleteKnowledgeConnection(scope, id) : store.deleteConnection(scope, id))
    if (!deleted) return
    confirming.value = undefined
    await refresh()
  }

  const groups = computed(() => {
    const connections = sources.value?.connections ?? trackers.value.connections
    const device = TrackerConnectionScope.DEVICE
    const company = TrackerConnectionScope.ADMIN
    const local = groupProviders(device, sources.value?.deviceProviders ?? trackers.value.providers, connections)
    const result = [{ scope: device, providers: local, editable: true }]
    if (isAdmin.value || connections.some(c => c.scope === company)) {
      const providers = groupProviders(company, sources.value?.companyProviders ?? trackers.value.providers, connections)
      result.push({ scope: company, providers, editable: isAdmin.value })
    }
    return result
  })

  onMounted(() => load(false))
  watch(() => store.connection, () => load(false), { flush: 'sync' })
  return { groups, trackers, confirming, error, refresh, toggle, remove }
}
