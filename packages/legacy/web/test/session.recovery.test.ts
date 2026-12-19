import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useSessionStore } from '~/stores/session.store'
import { useRecoveryStore } from '~/stores/recovery.store'
import { changeSessionEffort, deleteSessionWithRecovery } from '~/composables/session/recovery'
import { createSessionState } from '~/lib/session/reducer'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  setActivePinia(createPinia())
  const store = useSessionStore()
  const transport = new MockTransport()
  store.transport = transport
  store.sessions.root = createSessionState('root', { title: 'Chat', effort: 'low' })
  store.order = ['root']
  store.currentId = 'root'
  return { store, transport, recovery: useRecoveryStore() }
}

it('rolls back effort and reopens a closed session only after confirmation', async () => {
  const { store, transport, recovery } = setup()
  const resume = vi.spyOn(store, 'resume').mockResolvedValue(undefined)
  const change = vi.spyOn(transport, 'setEffort').mockRejectedValueOnce(new Error('session root is not open')).mockResolvedValue(undefined)
  const result = changeSessionEffort('root', 'high')
  await vi.waitFor(() => expect(recovery.active?.explanation).toContain('Chat'))
  expect(resume).not.toHaveBeenCalled()
  expect(store.effort.root).toBeUndefined()
  expect(store.sessions.root!.meta.effort).toBe('low')
  await recovery.confirm()
  await result
  expect(resume).toHaveBeenCalledWith('root')
  expect(change).toHaveBeenCalledTimes(2)
  expect(store.sessions.root!.meta.effort).toBe('high')
})

it('preserves the active chat on a failed delete until confirmed retry succeeds', async () => {
  const { store, transport, recovery } = setup()
  const remove = vi.spyOn(transport, 'deleteSession').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
  const result = deleteSessionWithRecovery('root')
  await vi.waitFor(() => expect(recovery.active?.destructive).toBe(true))
  expect(store.order).toEqual(['root'])
  expect(store.currentId).toBe('root')
  expect(remove).toHaveBeenCalledOnce()
  await recovery.confirm()
  await result
  expect(remove).toHaveBeenCalledTimes(2)
  expect(store.currentId).toBe('')
  expect(store.sessions.root).toBeUndefined()
})
