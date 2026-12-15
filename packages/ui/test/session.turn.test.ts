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
