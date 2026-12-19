import { onScopeDispose, ref, watch } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { canRetry, useRecoveryStore } from '~/stores/recovery.store'
import { errorText } from '~/lib/error'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param request Current transcript request, replaced or resolved by the session stream.
 * @returns Reply controls that stay locked until resolution and invalidate retries on navigation.
 */
export function useRequestReply(request: () => { id: string, state: string }) {
  const connection = useConnectionStore()
  const recovery = useRecoveryStore()
  const busy = ref(false)
  const disposed = ref(false)
  const error = ref<string>()
  watch([request, () => connection.version], () => {
    busy.value = false
    error.value = undefined
  }, { flush: 'sync' })
  onScopeDispose(() => {
    disposed.value = true
  })

  async function send(explanation: string, perform: () => Promise<void>) {
    const item = request()
    if (busy.value || disposed.value || item.state !== 'pending') return
    const version = connection.version
    if (!version) {
      error.value = tt('Not connected')
      return
    }
    const current = () => !disposed.value && connection.version === version && request() === item && item.state === 'pending'
    busy.value = true
    error.value = undefined
    try {
      await perform()
    } catch (cause) {
      if (current() && canRetry(cause) && await recovery.offer(cause, {
        title: tt('Send reply again?'), explanation, current, perform
      })) return
      if (!current()) return
      error.value = errorText(cause)
      busy.value = false
    }
  }

  return { send, busy, error }
}
