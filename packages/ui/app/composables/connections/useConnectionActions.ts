import { onScopeDispose, shallowReactive, watch } from 'vue'
import { errorText } from '~/lib/error'

type Operation = 'authorize' | 'test' | 'manifest'

/**
 * Scope independent sign-in, test and registration requests to their active connection.
 * @param identity Reactive connection or selection identity.
 * @param report Present a failure only while the originating action is current.
 * @returns A scoped action runner, per-operation pending state and cancellation for replaced credentials.
 */
export function useConnectionActions(identity: () => unknown, report: (id: string, message: string) => void) {
  const pending = shallowReactive(new Map<string, AbortController>())

  function cancelAction(id: string, operation: Operation) {
    const key = operation + ':' + id
    pending.get(key)?.abort()
    pending.delete(key)
  }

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

  return { run, busy, cancel, cancelAction }
}
