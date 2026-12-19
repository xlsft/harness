import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { Code, ConnectError } from '@connectrpc/connect'
import { useRecoveryStore, canRetry } from '~/stores/recovery.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

beforeEach(() => {
  setActivePinia(createPinia())
})

function request() {
  const valid = ref(true)
  const perform = vi.fn(async () => {})
  const result = useRecoveryStore().offer(new Error('offline'), {
    title: 'Edit', explanation: 'Reconnect', current: () => valid.value, perform
  })
  return { result, perform, valid }
}

it('waits for confirmation, serializes requests and only runs the confirmed operation once', async () => {
  const store = useRecoveryStore()
  const first = request()
  const second = request()
  expect(first.perform).not.toHaveBeenCalled()
  await Promise.all([store.confirm(), store.confirm()])
  expect(await first.result).toBe(true)
  expect(first.perform).toHaveBeenCalledOnce()
  store.cancel()
  expect(await second.result).toBe(false)
  expect(second.perform).not.toHaveBeenCalled()
})

it('rejects stale targets and outstanding confirmations on reconnect', async () => {
  const session = useSessionStore()
  session.transport = new MockTransport()
  const first = request()
  const second = request()
  first.valid.value = false
  expect(await first.result).toBe(false)
  session.transport = null
  expect(await second.result).toBe(false)
  expect(useRecoveryStore().active).toBeUndefined()
})

it('shows a failed correction and waits for a fresh confirmation', async () => {
  const store = useRecoveryStore()
  const attempt = request()
  attempt.perform.mockRejectedValueOnce(new Error('unavailable'))
  await store.confirm()
  expect(store.failure).toBe('unavailable')
  expect(attempt.perform).toHaveBeenCalledOnce()
  await store.confirm()
  expect(await attempt.result).toBe(true)
  expect(canRetry(new ConnectError('offline', Code.PermissionDenied))).toBe(false)
  expect(canRetry(new ConnectError('busy', Code.Unavailable))).toBe(true)
})
