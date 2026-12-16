import { watch } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'

/**
 * Activate account settings for each server, including direct server switches.
 * @param load Create the connection's local state and start its initial read.
 * @param clear Retire that state before switching servers or leaving the panel.
 * @returns The connection whose version identifies outstanding actions.
 */
export function useAccountConnection(load: () => void, clear: () => void) {
  const connection = useConnectionStore()
  watch(() => connection.version, (version, _, cleanup) => {
    if (!version) return
    cleanup(clear)
    load()
  }, { immediate: true, flush: 'sync' })
  return connection
}
