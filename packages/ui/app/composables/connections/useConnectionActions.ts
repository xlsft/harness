import { onScopeDispose, shallowReactive, watch } from 'vue'
import { errorText } from '~/lib/error'

/**
 * Wait between status checks without keeping a closed view alive.
 * @param signal Cancellation for the current authorization.
 * @param delay Milliseconds between service polls.
 * @returns A promise settled by the timer or cancellation.
 */
export function waitForPoll(signal: AbortSignal, delay: number) {
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    function cancel() {
      clearTimeout(timer)
      resolve()
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

type Operation = 'authorize' | 'test' | 'manifest'

/**
 * Scope independent sign-in, test and registration requests to their active connection.
 * @param identity Reactive connection or selection identity.
 * @param report Present a failure only while the originating action is current.
 * @returns A scoped action runner, per-operation pending state and cancellation for replaced credentials.
 */
export function useConnectionActions(identity: () => unknown, report: (id: string, message: string) => void) {
  const pending = shallowReactive(new Map<string, AbortController>())

  function cancel() {
    for (const controller of pending.values()) controller.abort()
    pending.clear()
  }
  watch(identity, cancel, { flush: 'sync' })
  onScopeDispose(cancel)

  async function run(id: string, action: (signal: AbortSignal) => Promise<void>, operation: Operation = 'authorize') {
    const key = operation + ':' + id
    if (operation === 'manifest' && pending.has(key)) return false
    pending.get(key)?.abort()
    const controller = new AbortController()
    pending.set(key, controller)
    try {
      await action(controller.signal)
      return !controller.signal.aborted
    } catch (cause) {
      if (!controller.signal.aborted) report(id, errorText(cause))
      return false
    } finally {
      if (!controller.signal.aborted) pending.delete(key)
    }
  }

  function busy(id: string, operation: Operation = 'authorize') {
    return pending.has(operation + ':' + id)
  }

  return { run, busy, cancel }
}
