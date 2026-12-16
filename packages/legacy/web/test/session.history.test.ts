import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { createSessionState } from '~/lib/session/reducer'
import { useSessionStore } from '~/stores/session.store'
import { sessionInfo } from '~~/test/fixtures/session/events'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  const store = useSessionStore(createPinia())
  const transport = new MockTransport({ tick: 0 })
  store.transport = transport
  const update = vi.spyOn(transport, 'updateSession').mockImplementation(async (id, patch) => sessionInfo({
    id, archived: patch.archived, pinned: patch.pinned
  }))
  const remove = vi.spyOn(transport, 'deleteSession').mockResolvedValue(undefined)
  store.sessions.root = createSessionState('root', { cwd: '/project' })
  store.sessions.child = createSessionState('child', { parentId: 'root' })
  store.sessions.leaf = createSessionState('leaf', { parentId: 'child' })
  store.order = ['root', 'child', 'leaf']
  return { store, transport, update, remove }
}

it('archives descendants at every depth and leaves archived sessions alone', async () => {
  const { store, update } = setup()
  store.sessions.child!.meta.archived = true
  store.currentId = 'leaf'
  const stop = vi.fn()
  store.unsubscribers.leaf = stop
  await store.archive('root')
  expect(update.mock.calls).toEqual([
    ['root', { archived: true, pinned: false }],
    ['leaf', { archived: true, pinned: false }]
  ])
  expect(stop).toHaveBeenCalledWith(true)
  expect(store.currentId).toBe('')
  store.$dispose()
})

it('detaches only direct children before deleting a parent', async () => {
  const { store, update, remove } = setup()
  await store.deleteSession('root')
  expect(update).toHaveBeenCalledExactlyOnceWith('child', { detachFromParent: true })
  expect(update).toHaveBeenCalledBefore(remove)
  expect(remove).toHaveBeenCalledExactlyOnceWith('root')
  expect(store.order).toEqual(['child', 'leaf'])
  expect(store.sessions.child!.meta.parentId).toBe('')
  expect(store.sessions.leaf!.meta.parentId).toBe('child')
  store.$dispose()
})

it('keeps the parent and restores the child link if detachment fails', async () => {
  const { store, update, remove } = setup()
  update.mockRejectedValueOnce(new Error('offline'))
  await expect(store.deleteSession('root')).rejects.toThrow('offline')
  expect(store.sessions.child!.meta.parentId).toBe('root')
  expect(store.order).toEqual(['root', 'child', 'leaf'])
  expect(remove).not.toHaveBeenCalled()
  store.$dispose()
})

it('shares one resume between reads and retries each closed-session call once', async () => {
  const { store, transport } = setup()
  const resume = vi.spyOn(transport, 'createSession').mockResolvedValue(sessionInfo({ id: 'root' }))
  const first = vi.fn().mockRejectedValueOnce(new Error('not open')).mockResolvedValue('files')
  const second = vi.fn().mockRejectedValue(new Error('not open'))
  const calls = [store.whenOpen('root', first), store.whenOpen('root', second)]
  await Promise.all([expect(calls[0]).resolves.toBe('files'), expect(calls[1]).rejects.toThrow('not open')])
  expect(resume).toHaveBeenCalledExactlyOnceWith({ cwd: '/project', resumeSessionId: 'root' })
  expect(second).toHaveBeenCalledTimes(2)
  store.$dispose()
})

it('does not retry a closed-session operation on a replacement client', async () => {
  const { store, transport } = setup()
  const pending = Promise.withResolvers<ReturnType<typeof sessionInfo>>()
  const started = Promise.withResolvers<boolean>()
  vi.spyOn(transport, 'createSession').mockImplementation(() => {
    started.resolve(true)
    return pending.promise
  })
  const call = vi.fn().mockRejectedValueOnce(new Error('not open')).mockResolvedValue('wrong client')
  const result = store.whenOpen('root', call)
  await started.promise
  store.transport = new MockTransport()
  pending.resolve(sessionInfo({ id: 'root', title: 'obsolete' }))
  await expect(result).rejects.toThrow('not open')
  expect(call).toHaveBeenCalledOnce()
  expect(store.sessions.root?.meta.title).not.toBe('obsolete')
  store.$dispose()
})

it('does not start a resume if the original client has already changed', async () => {
  const { store } = setup()
  const resume = vi.spyOn(store, 'resume').mockResolvedValue(undefined)
  const call = vi.fn().mockRejectedValue(new Error('not open'))
  const result = store.whenOpen('root', call)
  store.transport = new MockTransport()
  await expect(result).rejects.toThrow('not open')
  expect(resume).not.toHaveBeenCalled()
  store.$dispose()
})

it('shares recovery only within one client even for identical session IDs', async () => {
  const { store, transport } = setup()
  const old = Promise.withResolvers<ReturnType<typeof sessionInfo>>()
  const next = Promise.withResolvers<ReturnType<typeof sessionInfo>>()
  vi.spyOn(transport, 'createSession').mockReturnValue(old.promise)
  const previous = store.resume('root')
  const replacement = new MockTransport()
  const create = vi.spyOn(replacement, 'createSession').mockReturnValue(next.promise)
  store.transport = replacement
  const active = store.resume('root')
  expect(create).toHaveBeenCalledOnce()
  old.resolve(sessionInfo({ id: 'root', title: 'old' }))
  await previous
  const joined = store.resume('root')
  expect(create).toHaveBeenCalledOnce()
  next.resolve(sessionInfo({ id: 'root', title: 'active' }))
  await Promise.all([active, joined])
  expect(store.sessions.root?.meta.title).toBe('active')
  store.$dispose()
})

it('preserves subscriptions created synchronously while forgetting another session', () => {
  const { store } = setup()
  const next = vi.fn()
  store.unsubscribers.root = () => {
    store.unsubscribers.child = next
  }
  store.forget('root')
  expect(store.unsubscribers.root).toBeUndefined()
  expect(store.unsubscribers.child).toBe(next)
  store.$dispose()
})

it('never deletes a parent on a replacement server after detaching a child', async () => {
  const { store, update, remove } = setup()
  const detached = Promise.withResolvers<ReturnType<typeof sessionInfo>>()
  update.mockReturnValueOnce(detached.promise)
  const deletion = store.deleteSession('root')
  const replacement = new MockTransport()
  const otherDelete = vi.spyOn(replacement, 'deleteSession').mockResolvedValue(undefined)
  store.transport = replacement
  detached.resolve(sessionInfo({ id: 'child' }))
  await deletion
  expect(remove).not.toHaveBeenCalled()
  expect(otherDelete).not.toHaveBeenCalled()
  expect(store.order).toContain('root')
  store.$dispose()
})

it('stops archiving descendants when the active server changes', async () => {
  const { store, update } = setup()
  const archived = Promise.withResolvers<ReturnType<typeof sessionInfo>>()
  update.mockReturnValueOnce(archived.promise)
  const operation = store.archive('root')
  const replacement = new MockTransport()
  const otherUpdate = vi.spyOn(replacement, 'updateSession').mockResolvedValue(sessionInfo({ id: 'child' }))
  store.transport = replacement
  archived.resolve(sessionInfo({ id: 'root', archived: true }))
  await operation
  expect(otherUpdate).not.toHaveBeenCalled()
  store.$dispose()
})

it.each(['accepted', 'refused'])('isolates a late deletion from a new server listing (%s)', async (outcome) => {
  const { store, remove } = setup()
  const pending = Promise.withResolvers<undefined>()
  remove.mockReturnValueOnce(pending.promise)
  const deletion = store.deleteSession('leaf')
  const replacement = new MockTransport()
  const rows = outcome === 'accepted' ? [sessionInfo({ id: 'leaf', title: 'Other server' })] : []
  vi.spyOn(replacement, 'listSessions').mockResolvedValue(rows)
  store.transport = replacement
  await store.refreshList()
  if (outcome === 'accepted') {
    pending.resolve(undefined)
    await deletion
    expect(store.sessions.leaf?.meta.title).toBe('Other server')
  } else {
    pending.reject(new Error('refused'))
    await expect(deletion).rejects.toThrow('refused')
  }
  expect(store.order).toEqual(rows.map(row => row.id))
  store.$dispose()
})

it('does not continue a delete across a reconnect that reuses the transport', async () => {
  const { store, update, remove } = setup()
  const original = store.transport
  const detached = Promise.withResolvers<ReturnType<typeof sessionInfo>>()
  update.mockReturnValueOnce(detached.promise)
  const deletion = store.deleteSession('root')
  store.transport = null
  store.transport = original
  detached.resolve(sessionInfo({ id: 'child' }))
  await deletion
  expect(remove).not.toHaveBeenCalled()
  store.$dispose()
})
