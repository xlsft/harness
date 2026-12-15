import { useConnectionStore } from '~/stores/connection.store'
import { useVcsStore } from '~/stores/vcs.store'
// The server's code host connections as choices for a "vcs" sign-in's vcs_connection_id. Only admins can list them; for
// anyone else the list is empty and the form keeps a typed id.
import type { OptionChoice } from '~/lib/issues/types'

export function useVcsChoices() {
  const connection = useConnectionStore()
  const vcs = useVcsStore()
  const list = ref<OptionChoice[]>([])
  async function load() {
    const id = connection.version
    if (!id) {
      list.value = []
      return
    }
    const conns = await vcs.connections().catch(() => [])
    if (id !== connection.version) return
    list.value = conns.map(c => ({ value: c.id, label: c.name || c.baseUrl, hint: c.healthy ? c.baseUrl : c.lastError || tt('not working') }))
  }
  onMounted(load)
  watch(() => connection.version, load)
  return computed(() => ({ vcs_connection_id: list.value }))
}
