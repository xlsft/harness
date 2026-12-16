import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { SessionStatus } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionStore } from '~/stores/session.store'
import { sessionInfo } from '~~/test/fixtures/session/events'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  const store = useSessionStore(createPinia())
  const transport = new MockTransport({ tick: 0 })
  store.transport = transport
  return { store, list: vi.spyOn(transport, 'listSessions') }
}

it('recognizes cached session links even outside the latest list', async () => {
  const { store, list } = setup()
  list.mockResolvedValueOnce([sessionInfo({ id: 'cached' })]).mockResolvedValueOnce([])
  await store.refreshList()
  await store.refreshList()
  expect(store.order).toEqual([])
  expect(store.isSessionMissing('cached')).toBe(false)
  expect(store.isSessionMissing('other')).toBe(true)
  store.$dispose()
})

it('keeps all listed rows ordered while excluding archived rows from the sidebar', async () => {
  const { store, list } = setup()
  list.mockResolvedValue([sessionInfo({ id: 'old', archived: true }), sessionInfo({ id: 'primary' })])
  await store.refreshList()
  expect(store.orderedSessions.map(row => row.meta.id)).toEqual(['old', 'primary'])
  expect(store.sessionList.map(row => row.meta.id)).toEqual(['primary'])
  expect(store.defaultSessionId).toBe('old')
  store.currentId = 'primary'
  expect(store.defaultSessionId).toBe('primary')
  expect(store.current).toBe(store.sessions.primary)
  store.$dispose()
})

it('uses the listed status to reconcile a stream without replacing its live metadata', async () => {
  const { store, list } = setup()
  list.mockResolvedValueOnce([sessionInfo({ id: 'live', title: 'Current', status: SessionStatus.WORKING })])
  await store.refreshList()
  const reconcile = vi.spyOn(store, 'reconcile')
  store.unsubscribers.live = vi.fn()
  list.mockResolvedValueOnce([sessionInfo({ id: 'live', title: 'Earlier', status: SessionStatus.IDLE })])
  await store.refreshList()
  expect(reconcile).toHaveBeenCalledWith('live', 'idle')
  expect(store.sessions.live?.meta).toMatchObject({ title: 'Current', status: 'working' })
  store.$dispose()
})

it('marks only a local background session unread when the list shows it became idle', async () => {
  const { store, list } = setup()
  const rows = ['background', 'current', 'remote', 'unread'].map(id => ({ id, remote: id === 'remote', unread: id === 'unread' }))
  list.mockResolvedValueOnce(rows.map(row => sessionInfo({ ...row, status: SessionStatus.WORKING })))
  await store.refreshList()
  store.currentId = 'current'
  const update = vi.spyOn(store, 'updateSession').mockResolvedValue(undefined)
  list.mockResolvedValueOnce(rows.map(row => sessionInfo({ ...row, status: SessionStatus.IDLE })))
  await store.refreshList()
  expect(update).toHaveBeenCalledExactlyOnceWith('background', { unread: true })
  store.$dispose()
})

it('keeps a newly created session in front of other rows returned by a slow poll', async () => {
  const { store, list } = setup()
  const pending = Promise.withResolvers<ReturnType<typeof sessionInfo>[]>()
  list.mockReturnValueOnce(pending.promise)
  const reading = store.refreshList()
  vi.spyOn(store.transport!, 'createSession').mockResolvedValue(sessionInfo({ id: 'new' }))
  vi.spyOn(store, 'open').mockImplementation(() => {})
  await store.createSession({ cwd: '/work' })
  pending.resolve([sessionInfo({ id: 'other' })])
  await reading
  expect(store.order).toEqual(['new', 'other'])
  store.$dispose()
})

it('does not restore a deleted session from a list requested before deletion', async () => {
  const { store, list } = setup()
  const rows = [sessionInfo({ id: 'deleted' }), sessionInfo({ id: 'other' })]
  list.mockResolvedValueOnce(rows)
  await store.refreshList()
  const pending = Promise.withResolvers<typeof rows>()
  list.mockReturnValueOnce(pending.promise)
  const reading = store.refreshList()
  vi.spyOn(store.transport!, 'deleteSession').mockResolvedValue(undefined)
  await store.deleteSession('deleted')
  pending.resolve([rows[0]!, sessionInfo({ id: 'other', title: 'Updated' })])
  await reading
  expect(store.order).toEqual(['other'])
  expect(store.sessions.deleted).toBeUndefined()
  expect(store.sessions.other?.meta.title).toBe('Updated')
  store.$dispose()
})

it('keeps a pending deletion hidden through a poll and restores the original position on failure', async () => {
  const { store, list } = setup()
  const rows = ['a', 'b', 'c'].map(id => sessionInfo({ id }))
  list.mockResolvedValue(rows)
  await store.refreshList()
  const pending = Promise.withResolvers<undefined>()
  vi.spyOn(store.transport!, 'deleteSession').mockReturnValueOnce(pending.promise)
  const deleting = store.deleteSession('b')
  await store.refreshList()
  expect(store.order).toEqual(['a', 'c'])
  pending.reject(new Error('refused'))
  await expect(deleting).rejects.toThrow('refused')
  expect(store.order).toEqual(['a', 'b', 'c'])
  store.$dispose()
})

it('reuses known transcript links but refreshes work links before selecting them', async () => {
  const { store, list } = setup()
  list.mockResolvedValue([sessionInfo({ id: 'linked' })])
  const open = vi.spyOn(store, 'open').mockImplementation(() => {})
  await store.openLinked('linked')
  await store.openLinked('linked')
  expect(list).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(2)
  list.mockRejectedValueOnce(new Error('offline'))
  await expect(store.openLinked('linked', 'work')).rejects.toThrow('offline')
  expect(open).toHaveBeenCalledTimes(2)
  store.$dispose()
})

it('follows server ordering and ignores cached transcripts outside the list', async () => {
  const { store, list } = setup()
  const other = sessionInfo({ id: 'other' })
  list.mockResolvedValueOnce([sessionInfo({ id: 'primary' }), other]).mockResolvedValueOnce([other]).mockResolvedValueOnce([])
  await store.refreshList()
  expect(store.defaultSessionId).toBe('primary')
  await store.refreshList()
  expect(store.sessions.primary).toBeDefined()
  expect(store.defaultSessionId).toBe('other')
  await store.refreshList()
  expect(store.defaultSessionId).toBeUndefined()
  store.$dispose()
})

it('withdraws the first listed session during deletion and restores it if deletion fails', async () => {
  const { store, list } = setup()
  list.mockResolvedValue([sessionInfo({ id: 'primary' }), sessionInfo({ id: 'other' })])
  await store.refreshList()
  const pending = Promise.withResolvers<undefined>()
  vi.spyOn(store.transport!, 'deleteSession').mockReturnValueOnce(pending.promise)
  const deleting = store.deleteSession('primary')
  await store.refreshList()
  expect(store.defaultSessionId).toBe('other')
  pending.reject(new Error('refused'))
  await expect(deleting).rejects.toThrow('refused')
  expect(store.defaultSessionId).toBe('primary')
  store.$dispose()
})

it('does not promote a demo ID ahead of the first server result', async () => {
  const { store, list } = setup()
  list.mockResolvedValue([sessionInfo({ id: 'first' }), sessionInfo({ id: 's-gateway' })])
  await store.refreshList()
  expect(store.defaultSessionId).toBe('first')
  store.$dispose()
})
