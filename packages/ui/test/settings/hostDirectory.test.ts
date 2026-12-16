import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useHostDirectory } from '~/composables/hosts/useHostDirectory'
import type { HostView } from '~/lib/hosts/types'
import { useHostsStore } from '~/stores/hosts.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

afterEach(() => {
  vi.useRealTimers()
})

function setup() {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  const machines = useHostsStore()
  const slow = Promise.withResolvers<HostView[]>()
  const list = vi.spyOn(machines, 'list').mockReturnValueOnce(slow.promise)
  const scope = effectScope()
  const directory = scope.run(useHostDirectory)!
  return { session, scope, slow, list, directory }
}

it('skips overlapping ticks and keeps the post-edit list when an older poll finishes last', async () => {
  const { scope, slow, list, directory } = setup()
  await vi.advanceTimersByTimeAsync(15_000)
  expect(list).toHaveBeenCalledOnce()
  await directory.refresh()
  expect(list).toHaveBeenLastCalledWith(expect.any(Boolean), { force: true })
  expect(directory.hosts.value.length).toBeGreaterThan(0)
  slow.resolve([])
  await vi.advanceTimersByTimeAsync(0)
  expect(directory.hosts.value.length).toBeGreaterThan(0)
  scope.stop()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(list).toHaveBeenCalledTimes(2)
})

it('retires a directory on disconnect and starts fresh on reconnect', async () => {
  const { session, scope, slow, list, directory } = setup()
  await vi.advanceTimersByTimeAsync(0)
  const client = session.transport
  session.transport = null
  session.transport = client
  await vi.advanceTimersByTimeAsync(0)
  expect(list).toHaveBeenCalledTimes(2)
  slow.reject(new Error('old server'))
  await vi.advanceTimersByTimeAsync(0)
  expect(directory.error.value).toBe('')
  expect(directory.hosts.value.length).toBeGreaterThan(0)
  session.transport = null
  expect(directory.hosts.value).toEqual([])
  expect(directory.work.value).toEqual([])
  expect(directory.groups.value).toEqual([])
  scope.stop()
})

it('discards a late registration token and releases the lock on a server switch', async () => {
  const { scope, session, directory, list } = setup()
  const input = { name: 'server', team: false, groupId: '', maxSessions: 4, maxSessionsPerUser: 0, allowedRepositories: [] }
  const machines = useHostsStore()
  const result = Promise.withResolvers<Awaited<ReturnType<typeof machines.create>>>()
  vi.spyOn(machines, 'create').mockReturnValueOnce(result.promise)
  const reset = vi.fn()
  const registration = directory.create(input, reset)
  expect(directory.creating.value).toBe(true)
  session.transport = markRaw(new MockTransport())
  await vi.advanceTimersByTimeAsync(0)
  expect(directory.creating.value).toBe(false)
  const calls = list.mock.calls.length
  result.resolve(await session.transport.hosts().create(input))
  await registration
  expect(reset).not.toHaveBeenCalled()
  expect(directory.token.value).toBe('')
  expect(list).toHaveBeenCalledTimes(calls)
  scope.stop()
})
