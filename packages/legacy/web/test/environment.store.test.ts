import { createRouterTransport } from '@connectrpc/connect'
import { createServiceResolver } from '~~/modules/rpc/runtime/client'
import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it, vi } from 'vitest'
import { AgentService, SetSessionFolderResponseSchema, RecentFolderSchema, ListRecentFoldersResponseSchema, type ListRecentFoldersResponse } from '~/gen/harness/agent/v1/agent_pb'
import { useDeviceStore } from '~/stores/device.store'
import { useEnvironmentStore } from '~/stores/environment.store'
import { useExtensionsStore } from '~/stores/extensions.store'
import { useScheduleStore } from '~/stores/schedule.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const client = markRaw(new MockTransport())
  session.transport = client
  const list = vi.spyOn(client.rpc(AgentService), 'listRecentFolders')
  return { session, client, list, environment: useEnvironmentStore() }
}

it('shares recent folders across concurrent sessions, imports and extensions only', async () => {
  const { list, environment } = setup()
  const folders = [create(RecentFolderSchema, { path: '/work' })]
  list.mockResolvedValue(create(ListRecentFoldersResponseSchema, { folders }))
  const [session, imports, paths] = await Promise.all([
    environment.listRecentFolders(),
    useDeviceStore().listRecentFolders(),
    useExtensionsStore().listFolders()
  ])
  expect(list).toHaveBeenCalledOnce()
  expect(session).toEqual(folders)
  expect(imports).toEqual(folders)
  expect(paths).toEqual(['/work'])
  await environment.listRecentFolders()
  expect(list).toHaveBeenCalledTimes(2)
})

it('loads server schedules without requesting recent folders from this machine', async () => {
  const { list } = setup()
  await useScheduleStore().load()
  expect(list).not.toHaveBeenCalled()
})

it('keeps the original failure for callers and lets the next read retry', async () => {
  const { list, environment } = setup()
  const failure = new Error('unavailable')
  list.mockRejectedValueOnce(failure).mockResolvedValue(create(ListRecentFoldersResponseSchema))
  await expect(environment.listRecentFolders()).rejects.toBe(failure)
  await expect(environment.listRecentFolders()).resolves.toEqual([])
})

it('retires an outstanding request even when reconnecting to the same client', async () => {
  const { session, client, list, environment } = setup()
  const first = Promise.withResolvers<ListRecentFoldersResponse>()
  const second = Promise.withResolvers<ListRecentFoldersResponse>()
  list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const previous = environment.listRecentFolders()
  session.transport = null
  session.transport = client
  const current = environment.listRecentFolders()
  first.resolve(create(ListRecentFoldersResponseSchema, { folders: [{ path: '/previous' }] }))
  await expect(previous).rejects.toThrow('Not connected')
  const joining = useExtensionsStore().listFolders()
  second.resolve(create(ListRecentFoldersResponseSchema))
  expect(await Promise.all([current, joining])).toEqual([[], []])
  expect(list).toHaveBeenCalledTimes(2)
})

it('uses generated service methods on the active connection without a folder adapter', async () => {
  const { session, environment } = setup()
  for (const name of ['first', 'next']) {
    const transport = createRouterTransport((router) => {
      router.rpc(AgentService.method.listBranches, ({ cwd }) => ({ current: name + cwd }))
      router.rpc(AgentService.method.listDirectory, ({ path }) => ({ path: name + path }))
      router.rpc(AgentService.method.listRecentFolders, () => ({ folders: [{ path: name }] }))
    })
    session.transport = Object.assign(new MockTransport(), { rpc: createServiceResolver(transport) })
    expect((await environment.listBranches('/src')).current).toBe(name + '/src')
    expect((await environment.listDirectory('/src')).path).toBe(name + '/src')
    expect((await environment.listRecentFolders())[0]?.path).toBe(name)
  }
  session.$dispose()
})

it('never reopens a moved session on a replacement connection or with a missing session', async () => {
  const { client, session, environment } = setup()
  const reopen = vi.spyOn(session, 'reopen')
  const result = create(SetSessionFolderResponseSchema, { session: { id: 'first', cwd: '/next' } })
  const pending = Promise.withResolvers<typeof result>()
  const move = vi.spyOn(client.rpc(AgentService), 'setSessionFolder').mockReturnValueOnce(pending.promise)
  const change = environment.changeFolder('first', '/next')
  expect(move).toHaveBeenCalledExactlyOnceWith({ sessionId: 'first', cwd: '/next' })
  session.transport = markRaw(new MockTransport())
  pending.resolve(result)
  await change
  expect(reopen).not.toHaveBeenCalled()

  session.transport = client
  move.mockResolvedValueOnce(create(SetSessionFolderResponseSchema))
  await expect(environment.changeFolder('first', '/next')).rejects.toThrow('the client returned no session')
  expect(reopen).not.toHaveBeenCalled()
  session.$dispose()
})

it('ignores a folder change completed after reconnecting the same client', async () => {
  const { client, session, environment } = setup()
  const reopen = vi.spyOn(session, 'reopen')
  const result = create(SetSessionFolderResponseSchema, { session: { id: 'first', cwd: '/old' } })
  const pending = Promise.withResolvers<typeof result>()
  vi.spyOn(client.rpc(AgentService), 'setSessionFolder').mockReturnValueOnce(pending.promise)

  const change = environment.changeFolder('first', '/old')
  session.transport = null
  session.transport = client
  pending.resolve(result)
  await change

  expect(reopen).not.toHaveBeenCalled()
  session.$dispose()
})
