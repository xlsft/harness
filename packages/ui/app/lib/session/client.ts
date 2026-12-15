import { createSharedRead } from '~/lib/sharedRead'
import { useConnectionStore } from '~/stores/connection.store'
import { computed, watch } from 'vue'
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

/**
 * @param load Read the current connection without retaining a completed snapshot.
 * @returns A shared reader which rejects results from a previous connection.
 */
export function useConnectionRead<T>(load: () => Promise<T>) {
  const connection = useConnectionStore()
  const pending = createSharedRead(async () => {
    const version = connection.version
    const result = await load()
    if (connection.version !== version) throw new Error('Not connected')
    return result
  })
  watch(() => connection.version, pending.invalidate, { flush: 'sync' })
  return pending.read
}
