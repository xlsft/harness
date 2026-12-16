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

it('reserves space for the selected session when four other sessions are busy', () => {
  const { store, subscribe } = setup()
  for (const id of ['a', 'b', 'c', 'd', 'selected']) {
    const session = createSessionState(id)
    session.meta.status = 'working'
    store.sessions[id] = session
    store.open(id)
  }
  expect(Object.keys(store.unsubscribers)).toEqual(['b', 'c', 'd', 'selected'])
  expect(subscribe.mock.results[0]!.value).toHaveBeenCalledOnce()
  store.$dispose()
})

it('protects the visible session when a background retry needs a slot', () => {
  vi.useFakeTimers()
  const { store } = setup()
  store.currentId = 'visible'
  for (const id of ['visible', 'a', 'b', 'c', 'retry']) {
    const session = createSessionState(id)
    session.meta.status = 'working'
    store.sessions[id] = session
    if (id === 'retry') store.retryStream(id)
    else store.subscribe(id)
  }
  vi.runOnlyPendingTimers()
  expect(Object.keys(store.unsubscribers)).toEqual(['visible', 'b', 'c', 'retry'])
  store.$dispose()
})

it('preserves sibling completion and replacement subscriptions during synchronous trim cleanup', () => {
  const { store, subscribe } = setup()
  store.currentId = 'visible'
  store.sessions.visible = createSessionState('visible')
  store.sessions.old = createSessionState('old')
  store.sessions.old.meta.status = 'idle'
  store.subscribe('visible')
  const visible = subscribe.mock.calls[0]![2]
  const stop = vi.fn(() => {
    visible.onEnd?.()
    store.subscribe('visible')
  })
  subscribe.mockImplementationOnce(() => stop)
  store.subscribe('old')
  store.trimStreams()
  expect(stop).toHaveBeenCalledOnce()
  expect(subscribe).toHaveBeenCalledTimes(3)
  expect(Object.keys(store.unsubscribers)).toEqual(['visible'])
  store.$dispose()
  expect(subscribe.mock.results[2]!.value).toHaveBeenCalledOnce()
})

it('prevents reentrant subscriptions until restart finishes stopping the old stream', () => {
  const { store, subscribe } = setup()
  store.sessions.first = createSessionState('first')
  const stop = vi.fn(() => {
    store.subscribe('first')
    expect(subscribe).toHaveBeenCalledOnce()
  })
  subscribe.mockImplementationOnce(() => stop)
  store.subscribe('first')
  store.restartStream('first')
  expect(stop).toHaveBeenCalledOnce()
  expect(subscribe).toHaveBeenCalledTimes(2)
  store.$dispose()
  expect(subscribe.mock.results[1]!.value).toHaveBeenCalledOnce()
})
