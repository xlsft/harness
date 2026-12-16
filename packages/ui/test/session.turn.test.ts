import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { RewindRequest_Mode as RewindMode } from '~/gen/harness/agent/v1/agent_pb'
import { createSessionState } from '~/lib/session/reducer'
import { INTERRUPT_SETTLE_MS, useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

const ID = 'session'

function setup() {
  const store = useSessionStore(createPinia())
  store.transport = new MockTransport({ tick: 0 })
  store.sessions[ID] = createSessionState(ID)
  const session = store.sessions[ID]
  session.meta.status = 'working'
  return { store, session, transport: store.transport }
}

afterEach(() => vi.useRealTimers())

it('retries a missing code checkpoint as conversation-only and restores its prompt', async () => {
  const { store, transport } = setup()
  const rewind = vi.spyOn(transport, 'rewind').mockRejectedValueOnce(new Error('No file history'))
    .mockResolvedValueOnce({ restoredPrompt: 'Try again', filesRestored: 0 })
  await store.rewind(ID, 'checkpoint')
  expect(rewind.mock.calls).toEqual([
    [ID, 'checkpoint', RewindMode.CODE_AND_CONVERSATION],
    [ID, 'checkpoint', RewindMode.CONVERSATION]
  ])
  expect(store.drafts[ID]).toBe('Try again')
  store.$dispose()
})

it('preserves the draft and propagates a rejected rewind during work', async () => {
  const { store, transport } = setup()
  const rewind = vi.spyOn(transport, 'rewind').mockRejectedValue(new Error('turn in progress'))
  store.drafts[ID] = 'Unsent'
  await expect(store.rewind(ID, 'checkpoint')).rejects.toThrow('turn in progress')
  expect(rewind).toHaveBeenCalledOnce()
  expect(store.drafts[ID]).toBe('Unsent')
  store.$dispose()
})

it('keeps a turn waiting for input subscribed after Stop', async () => {
  vi.useFakeTimers()
  const { store, session, transport } = setup()
  vi.spyOn(transport, 'interrupt').mockResolvedValue({ idle: false })
  const restart = vi.spyOn(store, 'restartStream')
  await store.interrupt(ID)
  session.meta.status = 'needs_input'
  session.pendingQuestion = 'question'
  vi.advanceTimersByTime(INTERRUPT_SETTLE_MS)
  expect(store.isBusy(ID)).toBe(true)
  expect(restart).not.toHaveBeenCalled()
  store.$dispose()
})

it('forwards explicit opt-out without changing the active session', async () => {
  const { store, transport } = setup()
  const set = vi.spyOn(transport, 'setAutoContinue').mockResolvedValue(undefined)
  await store.setAutoContinue(ID, false)
  expect(set).toHaveBeenCalledExactlyOnceWith(ID, false)
  store.$dispose()
})

it('ignores an idle reply when the next turn has already started', async () => {
  const { store, transport, session } = setup()
  session.turnStartedAt = 100
  vi.spyOn(transport, 'interrupt').mockResolvedValue({ idle: true })
  const stop = store.interrupt(ID)
  session.turnStartedAt = 200
  await stop
  expect(session.turnStartedAt).toBe(200)
  expect(store.isBusy(ID)).toBe(true)
  store.$dispose()
})

it('does not restart a later turn after the stop deadline', async () => {
  vi.useFakeTimers()
  const { store, session, transport } = setup()
  session.turnStartedAt = 100
  vi.spyOn(transport, 'interrupt').mockResolvedValue({ idle: false })
  const restart = vi.spyOn(store, 'restartStream')
  await store.interrupt(ID)
  session.turnStartedAt = 200
  vi.advanceTimersByTime(INTERRUPT_SETTLE_MS)
  expect(restart).not.toHaveBeenCalled()
  store.$dispose()
})

it.each(['client', 'snapshot', 'disposal'])('ignores a stop failure after %s invalidation', async (change) => {
  const { store, transport } = setup()
  vi.spyOn(transport, 'interrupt').mockRejectedValue(new Error('connection reset'))
  const stop = store.interrupt(ID)
  if (change === 'client') store.transport = new MockTransport({ tick: 0 })
  if (change === 'snapshot') store.sessions[ID] = createSessionState(ID)
  if (change === 'disposal') store.$dispose()
  await stop
  expect(store.error).toBe('')
  expect(store.connectionLost).toBe(false)
  if (change !== 'disposal') store.$dispose()
})

it('never retries a conversation rewind against a replacement client', async () => {
  const { store, transport } = setup()
  const first = vi.spyOn(transport, 'rewind').mockRejectedValue(new Error('No file history'))
  const replacement = new MockTransport({ tick: 0 })
  const second = vi.spyOn(replacement, 'rewind').mockResolvedValue({ restoredPrompt: 'Other session', filesRestored: 0 })
  const pending = store.rewind(ID, 'checkpoint')
  store.transport = replacement
  await pending
  expect(first).toHaveBeenCalledOnce()
  expect(second).not.toHaveBeenCalled()
  expect(store.drafts[ID]).toBeUndefined()
  store.$dispose()
})

it.each(['snapshot', 'disposal', 'reconnect'])('discards a late restored prompt after %s invalidation', async (change) => {
  const { store, transport } = setup()
  vi.spyOn(transport, 'rewind').mockResolvedValue({ restoredPrompt: 'Old draft', filesRestored: 0 })
  const pending = store.rewind(ID, 'checkpoint')
  if (change === 'snapshot') store.sessions[ID] = createSessionState(ID)
  else if (change === 'reconnect') {
    store.transport = null
    store.transport = transport
  } else store.$dispose()
  await pending
  expect(store.drafts[ID]).toBeUndefined()
  if (change !== 'disposal') store.$dispose()
})

it.each(['client', 'snapshot', 'disposal', 'current'])('reports a conversation-only rewind failure only for the original scope (%s)', async (change) => {
  const { store, transport } = setup()
  const fallback = Promise.withResolvers<never>()
  const started = Promise.withResolvers<undefined>()
  const rewind = vi.spyOn(transport, 'rewind')
    .mockRejectedValueOnce(new Error('No file history'))
    .mockImplementationOnce(() => {
      started.resolve(undefined)
      return fallback.promise
    })
  store.drafts[ID] = 'Unsent'
  const pending = store.rewind(ID, 'checkpoint')
  await started.promise
  expect(rewind).toHaveBeenLastCalledWith(ID, 'checkpoint', RewindMode.CONVERSATION)
  if (change === 'client') store.transport = new MockTransport({ tick: 0 })
  if (change === 'snapshot') store.sessions[ID] = createSessionState(ID)
  if (change === 'disposal') store.$dispose()
  fallback.reject(new Error('Checkpoint unavailable'))
  if (change === 'current') await expect(pending).rejects.toThrow('Checkpoint unavailable')
  else await expect(pending).resolves.toBeUndefined()
  expect(rewind).toHaveBeenCalledTimes(2)
  expect(store.drafts[ID]).toBe('Unsent')
  if (change !== 'disposal') store.$dispose()
})
