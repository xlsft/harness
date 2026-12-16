import { computed, shallowRef } from 'vue'
import { BoardScope, TrackerConnectionScope, type TrackerCapabilities, type TrackerConnection, type TrackerConnectionRef } from '~/lib/issues/types'
import { useTrackersStore } from '~/stores/trackers.store'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param target Project creation or the scope of the board being edited.
 * @returns The editor's available connections, provider hints, picker options and initial read.
 */
export function useTrackerChoices(target: 'project' | BoardScope) {
  const trackers = useTrackersStore()
  const connections = shallowRef<TrackerConnection[]>([])
  const providers = shallowRef<TrackerCapabilities[]>([])
  // Project pickers normally use bare IDs. Qualify the whole list if two scopes share an ID.
  const scoped = computed<boolean>(() => target !== 'project'
    || new Set(connections.value.map(connection => connection.id)).size !== connections.value.length)

  function keyOf({ scope, id }: Pick<TrackerConnectionRef, 'scope' | 'id'>) {
    return scoped.value ? `${scope}:${id}` : id
  }
  const byKey = computed(() => new Map(connections.value.map(connection => [keyOf(connection), connection])))

  function reference(key?: string) {
    const connection = key === undefined ? connections.value[0] : byKey.value.get(key)
    return connection && { scope: connection.scope, id: connection.id }
  }

  function queryExample(key: string) {
    const provider = byKey.value.get(key)?.provider
    return providers.value.find(entry => entry.provider === provider)?.queryExample || tt('A query')
  }

  const options = computed(() => {
    const choices = connections.value.map(connection => ({
      value: keyOf(connection),
      label: connection.scope === TrackerConnectionScope.DEVICE ? tt('{0} (this device)', [connection.name]) : connection.name
    }))
    if (target === 'project') choices.unshift({ value: '', label: tt('Internal') })
    return choices
  })

  async function load() {
    const catalog = await trackers.listConnections()
    providers.value = catalog.providers
    // Boards retain disabled connections so existing stage bindings stay visible.
    connections.value = catalog.connections.filter(connection => target === 'project'
      ? connection.enabled
      : target === BoardScope.PERSONAL || connection.scope === TrackerConnectionScope.ADMIN)
  }

  return { connections, providers, options, load, keyOf, reference, queryExample }
}
