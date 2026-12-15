import { shallowRef, watch } from 'vue'
import type { RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import { useConnectionStore } from '~/stores/connection.store'
import { useEnvironmentStore } from '~/stores/environment.store'

/**
 * @param active Whether the picker is open, defaulting to its mounted lifetime.
 * @returns Folder suggestions scoped to this opening and connection.
 */
export function useRecentFolders(active: () => boolean = () => true) {
  const connection = useConnectionStore()
  const environment = useEnvironmentStore()
  const recent = shallowRef<RecentFolder[]>([])

  watch(() => active() ? connection.version : 0, async (version, _, cleanup) => {
    recent.value = []
    if (!version) return
    let current = true
    cleanup(() => {
      current = false
    })
    // Clients without folder history still support manual selection.
    const folders = await environment.listRecentFolders().catch(() => [])
    if (current) recent.value = folders
  }, { immediate: true, flush: 'sync' })

  return recent
}
