import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import type { SessionInfo } from '~/gen/harness/agent/v1/agent_pb'
import { createSessionState } from '~/lib/session/reducer'
import { useSessionStore } from '~/stores/session.store'
import { sessionInfo } from '~~/test/fixtures/session/events'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  const store = useSessionStore(createPinia())
  const transport = new MockTransport({ tick: 0 })
  store.transport = transport
  store.sessions.a = createSessionState('a', { title: 'Original' })
  store.order = ['a']
  const update = vi.spyOn(transport, 'updateSession')
  const list = vi.spyOn(transport, 'listSessions')
  return { store, update, list, session: store.sessions.a }
}

it('applies an older pin reply without replacing a newer title', async () => {
  const { store, update, session } = setup()
  const pending = Promise.withResolvers<SessionInfo>()
  update.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(sessionInfo({ id: 'a', title: 'New' }))
  const pin = store.setPinned('a', true)
  await store.rename('a', 'New')
  expect(session.meta.pinned).toBe(true)
  pending.resolve(sessionInfo({ id: 'a', title: 'Original', pinned: true }))
  await pin
  expect(session.meta).toMatchObject({ title: 'New', pinned: true })
  store.$dispose()
})

it.each(['accept', 'reject'])('ignores an earlier rename after a newer success (%s)', async (result) => {
  const { store, update, session } = setup()
  const pending = Promise.withResolvers<SessionInfo>()
  update.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(sessionInfo({ id: 'a', title: 'Latest' }))
  const first = store.rename('a', 'First')
  await store.rename('a', 'Latest')
  if (result === 'accept') {
    pending.resolve(sessionInfo({ id: 'a', title: 'First' }))
    await first
  } else {
    pending.reject(new Error('refused'))
    await expect(first).rejects.toThrow('refused')
  }
  expect(session.meta.title).toBe('Latest')
  store.$dispose()
})

it('restores the confirmed title after two overlapping refusals', async () => {
  const { store, update, session } = setup()
  const first = Promise.withResolvers<SessionInfo>()
  const second = Promise.withResolvers<SessionInfo>()
  update.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const one = store.rename('a', 'First')
  const two = store.rename('a', 'Second')
  first.reject(new Error('refused'))
  await expect(one).rejects.toThrow('refused')
  expect(session.meta.title).toBe('Second')
  second.reject(new Error('refused'))
  await expect(two).rejects.toThrow('refused')
  expect(session.meta.title).toBe('Original')
  store.$dispose()
})

it('retains a newer title during an older poll while applying unrelated changes', async () => {
  const { store, update, list, session } = setup()
  const pending = Promise.withResolvers<SessionInfo[]>()
  list.mockReturnValueOnce(pending.promise)
  update.mockResolvedValueOnce(sessionInfo({ id: 'a', title: 'New' }))
  const poll = store.refreshList()
  await store.rename('a', 'New')
  pending.resolve([sessionInfo({ id: 'a', title: 'Old', pinned: true })])
  await poll
  expect(session.meta).toMatchObject({ title: 'New', pinned: true })
  list.mockResolvedValueOnce([sessionInfo({ id: 'a', title: 'Another device' })])
  await store.refreshList()
  expect(session.meta.title).toBe('Another device')
  store.$dispose()
})

it('rolls a later refusal back to the confirmed rename despite a poll during editing', async () => {
  const { store, update, list, session } = setup()
  const second = Promise.withResolvers<SessionInfo>()
  update.mockResolvedValueOnce(sessionInfo({ id: 'a', title: 'First' })).mockReturnValueOnce(second.promise)
  const one = store.rename('a', 'First')
  const two = store.rename('a', 'Second')
  await one
  list.mockResolvedValueOnce([sessionInfo({ id: 'a', title: 'Old', unread: true })])
  await store.refreshList()
  expect(session.meta).toMatchObject({ title: 'Second', unread: true })
  second.reject(new Error('refused'))
  await expect(two).rejects.toThrow('refused')
  expect(session.meta.title).toBe('First')
  store.$dispose()
})

it('drops a rename acknowledgement after reconnecting the same client', async () => {
  const { store, update, session, list } = setup()
  const transport = store.transport
  const pending = Promise.withResolvers<SessionInfo>()
  update.mockReturnValueOnce(pending.promise)
  const rename = store.rename('a', 'Old')
  store.transport = null
  store.transport = transport
  list.mockResolvedValueOnce([sessionInfo({ id: 'a', title: 'Current' })])
  await store.refreshList()
  expect(session.meta.title).toBe('Current')
  pending.resolve(sessionInfo({ id: 'a', title: 'Old' }))
  await rename
  expect(session.meta.title).toBe('Current')
  store.$dispose()
})
