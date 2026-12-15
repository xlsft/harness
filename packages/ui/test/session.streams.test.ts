import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createSessionState } from '~/lib/session/reducer'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const store = useSessionStore(createPinia())
  const transport = new MockTransport({ tick: 0 })
  const subscribe = vi.spyOn(transport, 'subscribe').mockImplementation(() => vi.fn())
  store.transport = transport
  return { store, subscribe }
}

afterEach(() => {
  vi.useRealTimers()
})

it('keeps the current idle session and the most recent busy streams when trimming', () => {
  const { store, subscribe } = setup()
  store.currentId = 'current'
  for (const id of ['current', 'a', 'idle', 'b', 'c', 'd']) {
    const session = createSessionState(id)
    session.meta.status = id === 'current' || id === 'idle' ? 'idle' : 'working'
    store.sessions[id] = session
    store.subscribe(id)
  }
  store.trimStreams()
  expect(Object.keys(store.unsubscribers)).toEqual(['current', 'b', 'c', 'd'])
  expect(subscribe.mock.results[1]!.value).toHaveBeenCalledOnce()
  expect(subscribe.mock.results[2]!.value).toHaveBeenCalledOnce()
  store.$dispose()
})

it('skips a delayed retry once the session is no longer visible or busy', () => {
  vi.useFakeTimers()
  const { store, subscribe } = setup()
  store.currentId = 'first'
  store.sessions.first = createSessionState('first')
  store.sessions.first.meta.status = 'idle'
  store.retryStream('first')
  store.currentId = 'other'
  vi.runOnlyPendingTimers()
  expect(subscribe).not.toHaveBeenCalled()
  store.$dispose()
})
