import { computed } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import { useConnectionStore } from '~/stores/connection.store'

/**
 * Scope connector changes to one selection and release its lock on replacement.
 * @param selection Current editor inputs or server and project.
 * @param changed Refresh only the view that started the write.
 * @param failed Show errors only in the originating view.
 * @returns A single-flight mutation runner and its pending state.
 */
export function useConnectorChanges(selection: () => unknown, changed: () => void, failed: (message: string) => void) {
  const connection = useConnectionStore()
  const actions = useConnectionActions(() => [connection.version, selection()], (_, message) => failed(message))
  const pending = computed<boolean>(() => actions.busy('connector'))

  async function change(action: () => Promise<unknown>) {
    if (pending.value) return false
    return actions.run('connector', async (signal) => {
      await action()
      if (!signal.aborted) changed()
    })
  }

  return { change, pending }
}
