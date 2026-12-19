import { onMounted, onScopeDispose, ref, watch } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'

/**
 * Keep reads and writes scoped to the mounted settings directory.
 * @param identity Active server revision.
 * @param load Read the directory, forcing fresh data after a change.
 * @param reset Discard the previous server's rows and selection.
 * @returns Replaceable reads and independent write locks held through refresh.
 */
export function useConnectionDirectory(identity: () => number, load: (force: boolean) => Promise<void>, reset: () => void) {
  const error = ref<string>('')
  const reads = useConnectionActions(identity, (_, message) => {
    if (!error.value) error.value = message
  })
  const writes = useConnectionActions(identity, (_, message) => {
    error.value = message
  })
  let disposed = false

  async function refresh() {
    if (disposed) return
    error.value = ''
    await load(true)
  }

  async function change(id: string, action: (signal: AbortSignal) => Promise<unknown>) {
    if (disposed || writes.busy(id)) return false
    return writes.run(id, async (signal) => {
      error.value = ''
      await action(signal)
      if (!signal.aborted) await refresh()
    })
  }

  onMounted(() => load(false))
  onScopeDispose(() => {
    disposed = true
  })
  watch(identity, () => {
    error.value = ''
    reset()
    void load(false)
  }, { flush: 'sync' })

  return { error, refresh, read: reads.run, pending: writes.busy, change }
}
