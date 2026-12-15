import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { SessionStatus } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionStore } from '~/stores/session.store'
import { sessionInfo } from '~~/modules/rpc/runtime/events'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { MAIN_SESSION } from '~~/modules/rpc/runtime/scenario'

function setup() {
  const store = useSessionStore(createPinia())
  const transport = new MockTransport({ tick: 0 })
  store.transport = transport
  return { store, list: vi.spyOn(transport, 'listSessions') }
}

it('keeps all listed rows ordered while excluding archived rows from the sidebar', async () => {
  const { store, list } = setup()
  list.mockResolvedValue([sessionInfo({ id: 'old', archived: true }), sessionInfo({ id: MAIN_SESSION })])
  await store.refreshList()
  expect(store.orderedSessions.map(row => row.meta.id)).toEqual(['old', MAIN_SESSION])
  expect(store.sessionList.map(row => row.meta.id)).toEqual([MAIN_SESSION])
  expect(store.defaultSessionId).toBe(MAIN_SESSION)
  store.currentId = 'old'
  expect(store.defaultSessionId).toBe('old')
  expect(store.current).toBe(store.sessions.old)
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
