import { computed, shallowRef, watch } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useVcsStore } from '~/stores/vcs.store'
import type { OptionChoice } from '~/lib/issues/types'

/** @returns Code host choices for the active server. Non-admins can enter an ID manually. */
export function useVcsChoices() {
  const connection = useConnectionStore()
  const vcs = useVcsStore()
  const list = shallowRef<OptionChoice[]>([])

  watch(() => connection.version, async (version) => {
    list.value = []
    if (!version) return
    try {
      const { connections } = await vcs.listConnections({})
      if (version !== connection.version) return
      list.value = connections.map(c => ({
        value: c.id,
        label: c.displayName || c.baseUrl,
        hint: c.healthy ? c.baseUrl : c.lastError || tt('not working')
      }))
    } catch {
      // Listing connections requires admin access. The typed ID remains usable.
      return
    }
  }, { immediate: true })

  return computed<{ vcs_connection_id: OptionChoice[] }>(() => ({ vcs_connection_id: list.value }))
}
