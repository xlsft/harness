import { computed, shallowRef } from 'vue'
import { BoardScope, TrackerConnectionScope, type TrackerCapabilities, type TrackerConnection } from '~/lib/issues/types'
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
  const options = computed(() => {
    const choices = connections.value.map(({ id, name, scope }) => ({
      value: target === 'project' ? id : `${scope}:${id}`,
      label: scope === TrackerConnectionScope.DEVICE ? tt('{0} (this device)', [name]) : name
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

  return { connections, providers, options, load }
}
