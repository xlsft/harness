import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { Code, ConnectError } from '@connectrpc/connect'
import { useConnectionStore } from './connection.store'
import { errorText } from '~/lib/error'
import { isNetworkError } from '~/lib/session/streams'

interface Recovery {
  title: string
  explanation: string
  destructive?: boolean
  current: () => boolean
  options?: { label: string, value: string }[]
  perform: (choice: string) => Promise<unknown>
}

/**
 * @param cause Failure received for a mutation that can safely be repeated.
 * @returns Whether the transport indicates a temporary refusal.
 */
export function canRetry(cause: unknown) {
  if (cause instanceof ConnectError) return [Code.Unavailable, Code.DeadlineExceeded, Code.Aborted].includes(cause.code)
  return isNetworkError(errorText(cause)) || /offline|timed out/i.test(errorText(cause))
}

/** Serializes corrective actions and expires their confirmations on a connection or target change. */
export const useRecoveryStore = defineStore('recovery', () => {
  const connection = useConnectionStore()
  const queue = shallowRef<(Recovery & { reason: string, finish: (ok: boolean) => void })[]>([])
  const active = computed(() => queue.value[0])
  const choice = ref('')
  const ready = computed(() => !!active.value && (!active.value.options || active.value.options.some(option => option.value === choice.value)))
  const pending = ref(false)
  const failure = ref<string>()

  function finish(ok: boolean) {
    const action = active.value
    choice.value = ''
    failure.value = undefined
    pending.value = false
    queue.value = queue.value.slice(1)
    action?.finish(ok)
  }

  function clear() {
    while (active.value) finish(false)
  }

  watch(() => connection.version, clear, { flush: 'sync' })
  watch(() => [active.value, active.value?.current()], ([, valid]) => {
    if (valid === false && !pending.value) finish(false)
  }, { flush: 'sync' })
  onScopeDispose(clear)

  function offer(cause: unknown, action: Recovery) {
    if (!action.current()) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
      queue.value = [...queue.value, { ...action, reason: errorText(cause), finish: resolve }]
    })
  }

  async function confirm() {
    const action = active.value
    if (!action || pending.value || !ready.value) return
    if (!action.current()) return finish(false)
    pending.value = true
    try {
      await action.perform(choice.value)
      if (active.value === action) finish(true)
    } catch (cause) {
      if (active.value !== action) return
      if (!action.current()) return finish(false)
      failure.value = errorText(cause)
      pending.value = false
    }
  }

  function cancel() {
    if (!pending.value) finish(false)
  }

  return { active, pending, choice, ready, failure, offer, confirm, cancel }
})
