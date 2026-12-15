import { flushPromises } from '@vue/test-utils'
import { effectScope, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuditLog } from '~/composables/settings/useAuditLog'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup(visible = ref(true)) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = new MockTransport()
  const scope = effectScope()
  const read = vi.fn(async (cursor: string) => ({ rows: [cursor || 'initial'], next: cursor ? '' : 'older' }))
  const log = scope.run(() => useAuditLog(read, () => visible.value))!
  return { session, scope, read, log }
}

afterEach(() => {
  vi.useRealTimers()
})

it('invalidates pagination immediately and waits for the last filter edit before fetching', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { scope, log, read } = setup()
  await flushPromises()
  const older = Promise.withResolvers<{ rows: string[], next: string }>()
  read.mockReturnValueOnce(older.promise)
  const pending = log.more()
  await log.more()
  log.refresh(true)
  await vi.advanceTimersByTimeAsync(200)
  log.refresh(true)
  older.resolve({ rows: ['stale'], next: 'stale cursor' })
  await pending
  expect(log.loading.value).toBe(true)
  expect(log.rows.value).toEqual([])
  expect(log.next.value).toBeUndefined()
  await vi.advanceTimersByTimeAsync(249)
  expect(read.mock.calls).toEqual([[''], ['older']])
  await vi.advanceTimersByTimeAsync(1)
  await log.more()
  expect(log.rows.value).toEqual(['initial', 'older'])
  expect(log.next.value).toBeFalsy()
  scope.stop()
})

it('loads expanded sections only and ignores stale errors after reconnect or disposal', async () => {
  const open = ref(false)
  const { scope, session, log, read } = setup(open)
  expect(read).not.toHaveBeenCalled()
  const old = Promise.withResolvers<never>()
  read.mockReturnValueOnce(old.promise)
  open.value = true
  session.transport = new MockTransport()
  old.reject(new Error('old server'))
  await flushPromises()
  expect(log.error.value).toBeUndefined()
  expect(log.rows.value).toEqual(['initial'])
  session.transport = null
  expect(log.rows.value).toEqual([])
  session.transport = new MockTransport()
  scope.stop()
  await flushPromises()
  expect(log.rows.value).toEqual([])
})
