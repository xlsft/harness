import { createPinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SessionStatus } from '~/gen/harness/agent/v1/agent_pb'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import { STALL_MS, useSessionStore } from '~/stores/session.store'
import { sessionInfo } from '~~/test/fixtures/session/events'
import { MockTransport } from '~~/test/fixtures/transport'
import type { SubscribeHandlers } from '~~/modules/rpc/runtime/types'

const SESSION_ID = 'same'
const info = sessionInfo({ id: SESSION_ID, cwd: '/', title: 'Session', model: 'm', status: SessionStatus.WORKING })

function createWindow() {
  const store = useSessionStore(createPinia())
  const transport = new MockTransport({ tick: 0 })
  const streams: SubscribeHandlers[] = []
  const stop = vi.fn()
  transport.subscribe = (_id, _after, handlers) => {
    streams.push(handlers)
    return stop
  }
  const resume = vi.spyOn(transport, 'createSession').mockResolvedValue(info)
  store.transport = transport
  store.sessions[SESSION_ID] = createSessionState(SESSION_ID, sessionMeta(info))
  store.currentId = SESSION_ID
  return { store, streams, stop, resume }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

it('deduplicates resume requests only within the owning store', async () => {
  const first = createWindow()
  const second = createWindow()
  await Promise.all([first.store.resume(SESSION_ID), first.store.resume(SESSION_ID), second.store.resume(SESSION_ID)])
  expect(first.resume).toHaveBeenCalledTimes(1)
  expect(second.resume).toHaveBeenCalledTimes(1)
  first.store.$dispose()
  second.store.$dispose()
})

it('keeps independent watchdogs when two stores open the same session', () => {
  const first = createWindow()
  const second = createWindow()
  for (const { store, streams } of [first, second]) {
    store.subscribe(SESSION_ID)
    streams[0]!.onControl?.({ logId: 'log', session: info })
  }
  vi.advanceTimersByTime(STALL_MS)
  expect(first.streams).toHaveLength(2)
  expect(second.streams).toHaveLength(2)
  first.store.$dispose()
  second.store.$dispose()
})

it('cancels replay and retries when the owning store is disposed', () => {
  const first = createWindow()
  first.store.subscribe(SESSION_ID)
  first.streams[0]!.onControl?.({ logId: 'log' })
  first.store.retryStream(SESSION_ID)
  first.store.$dispose()
  expect(first.stop).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
  vi.advanceTimersByTime(STALL_MS)
  expect(first.streams).toHaveLength(1)
})

it('does not reconnect after disposal while a resume is pending', async () => {
  const { store, streams } = createWindow()
  const pending = store.resume(SESSION_ID)
  store.$dispose()
  await pending
  expect(streams).toHaveLength(0)
})

it('does not share retry timers across stores', () => {
  const first = createWindow()
  const second = createWindow()
  first.store.retryStream(SESSION_ID)
  second.store.retryStream(SESSION_ID)
  vi.advanceTimersByTime(1000)
  expect(first.streams).toHaveLength(1)
  expect(second.streams).toHaveLength(1)
  first.store.$dispose()
  second.store.$dispose()
})

it('does not replace a newer session list with an older poll', async () => {
  const { store } = createWindow()
  const pending = Promise.withResolvers<typeof info[]>()
  vi.spyOn(store.transport!, 'listSessions').mockReturnValueOnce(pending.promise).mockResolvedValueOnce([info])
  const slow = store.refreshList()
  await store.refreshList()
  pending.resolve([])
  await slow
  expect(store.order).toEqual([SESSION_ID])
  store.$dispose()
})

it('still applies a slow list when the following poll fails', async () => {
  const { store } = createWindow()
  const pending = Promise.withResolvers<typeof info[]>()
  vi.spyOn(store.transport!, 'listSessions').mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('offline'))
  const slow = store.refreshList()
  await expect(store.refreshList()).rejects.toThrow('offline')
  pending.resolve([info])
  await slow
  expect(store.order).toEqual([SESSION_ID])
  store.$dispose()
})
