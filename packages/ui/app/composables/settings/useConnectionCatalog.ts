import { computed, ref } from 'vue'
import { useConnectionDirectory } from './useConnectionDirectory'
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
  const trackers = ref<Awaited<ReturnType<IssuesApi['listConnections']>>>({ connections: [], providers: [] })
  const sources = ref<Awaited<ReturnType<IssuesApi['listKnowledgeConnections']>>>()
  const isAdmin = ref<boolean>(false)
  const confirming = ref<string>()
  const knowledge = variant === 'knowledge'
  const editor = ref<{ scope: TrackerConnectionScope, provider: string, connection?: Connection }>()
  const directory = useConnectionDirectory(() => store.connection, load, reset)

  function reset() {
    trackers.value = { connections: [], providers: [] }
    sources.value = undefined
    isAdmin.value = false
    confirming.value = undefined
    editor.value = undefined
  }

  async function load(force: boolean) {
    if (!store.connected) return
    await directory.read('catalog', async (signal) => {
      if (knowledge) {
        const result = await store.listKnowledgeConnections({ force })
        if (signal.aborted) return
        sources.value = result
      }
      const list = store.listConnections({ force })
      // A missing tracker catalog only disables borrowed sign-in for knowledge sources.
      const result = await (knowledge ? list.catch(() => ({ connections: [], providers: [] })) : list)
      if (signal.aborted) return
      trackers.value = result
      const admin = await users.isAdmin().catch(() => false)
      if (!signal.aborted) isAdmin.value = admin
    })
  }

  function toggle(connection: Connection) {
    const { id, scope, provider, name, baseUrl, auth, login, oauthClientId, enabled, allowPrivateNetwork, options } = connection
    const input = { id, provider, name, baseUrl, auth, login, oauthClientId, enabled: !enabled, allowPrivateNetwork, options: { ...options } }
    return directory.change(id, async () => {
      if ('query' in connection) {
        await store.saveKnowledgeConnection(scope, { ...input, query: connection.query, borrowConnectionId: connection.borrow?.id ?? '' })
        return
      }
      await store.saveConnection(scope, input)
    })
  }

  function remove({ id, scope }: Connection) {
    if (confirming.value !== id) {
      confirming.value = id
      return
    }
    return directory.change(id, async (signal) => {
      if (knowledge) await store.deleteKnowledgeConnection(scope, id)
      else await store.deleteConnection(scope, id)
      if (!signal.aborted && confirming.value === id) confirming.value = undefined
    })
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

  const { error, refresh, pending } = directory
  return { groups, trackers, editor, confirming, error, refresh, pending, toggle, remove }
}
