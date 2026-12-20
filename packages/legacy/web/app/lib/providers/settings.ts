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
  let revision = 0
  let pending: Promise<void> | undefined

  watch(() => session.transport, () => {
    version++
    pending = undefined
    error.value = undefined
    reset()
  }, { flush: 'sync' })
  onScopeDispose(() => {
    version++
  })

  async function request<T>(send: (api: ProvidersApi) => Promise<T>, apply: (result: T) => void, rollback?: () => void) {
    const connection = version
    if (!rollback && pending) {
      await pending
      if (connection !== version) return
    }
    // A refresh or edit retires older reads. Each optimistic save still owns its rollback.
    const operation = ++revision
    const current = () => connection === version && (rollback !== undefined || operation === revision)
    error.value = undefined
    try {
      const result = await send(client().providers())
      if (current()) apply(result)
    } catch (cause) {
      if (!current()) return
      rollback?.()
      error.value = errorText(cause)
    }
  }

  // Both APIs return a full snapshot. Prepare each patch against the confirmed
  // result of the previous write, including its rollback after a refusal.
  async function save<T>(
    target: Ref<T | null>,
    prepare: (current: T) => T,
    send: (api: ProvidersApi, next: T) => Promise<T>,
    sync?: () => void
  ) {
    const connection = version
    const previous = pending
    async function write() {
      if (previous) await previous
      const before = target.value
      if (connection !== version || before === null) return
      const next = prepare(before)
      target.value = next
      function settle(value: T) {
        target.value = value
        sync?.()
      }
      await request(api => send(api, next), settle, () => settle(before))
    }
    const operation = write()
    pending = operation
    try {
      await operation
    } finally {
      if (pending === operation) pending = undefined
    }
  }

  return { error: error as Readonly<typeof error>, request, save }
}
