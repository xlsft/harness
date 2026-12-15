import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { errorText } from '~/lib/error'
import { useSessionClient } from '~/lib/session/client'
import type { ProvidersApi } from './types'

/**
 * Scope provider choices, their optimistic edits and refusals to one connection.
 * @param reset Clear the domain snapshots when the connection changes.
 * @returns The store's error notice, guarded reads and optimistic saves.
 */
export function useProviderSettings(reset: () => void) {
  const { session, client } = useSessionClient()
  const error = ref<string>()
  let version = 0

  watch(() => session.transport, () => {
    version++
    error.value = undefined
    reset()
  }, { flush: 'sync' })
  onScopeDispose(() => {
    version++
  })

  async function request<T>(send: (api: ProvidersApi) => Promise<T>, apply: (result: T) => void, rollback?: () => void) {
    const current = version
    error.value = undefined
    try {
      const result = await send(client().providers())
      if (current === version) apply(result)
    } catch (cause) {
      if (current !== version) return
      rollback?.()
      error.value = errorText(cause)
    }
  }

  function save<T>(target: Ref<T | null>, next: T, send: (api: ProvidersApi) => Promise<T>, sync?: () => void) {
    const before = target.value
    target.value = next
    function settle(value: T | null) {
      target.value = value
      sync?.()
    }
    return request(send, settle, () => settle(before))
  }

  return { error: error as Readonly<typeof error>, request, save }
}
