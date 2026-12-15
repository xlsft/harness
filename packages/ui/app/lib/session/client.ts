import { computed } from 'vue'
import { useSessionStore } from '~/stores/session.store'

/**
 * Bind a domain store to its own Pinia instance, resolving the active transport on each call.
 * @returns Private session access, a required client lookup and reactive connection status.
 */
export function useSessionClient() {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client(message = 'Not connected') {
    const source = session.transport
    if (!source) throw new Error(message)
    return source
  }

  return { session, client, connected }
}
