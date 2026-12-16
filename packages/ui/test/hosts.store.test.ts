import { createPinia, setActivePinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it, vi } from 'vitest'
import type { HostView } from '~/lib/hosts/types'
import { useHostsStore } from '~/stores/hosts.store'
import { useScheduleStore } from '~/stores/schedule.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const client = markRaw(new MockTransport())
  session.transport = client
  const list = vi.spyOn(client.hosts(), 'list')
  return { session, client, list, hosts: useHostsStore() }
}

it('joins concurrent schedule and personal choices without exposing the administrator list', async () => {
  const { list, hosts } = setup()
  const schedules = useScheduleStore()
  const mine = Promise.withResolvers<HostView[]>()
  list.mockReturnValueOnce(mine.promise)
  const choices = schedules.loadChoices()
  const personal = hosts.list(false)
  const all = hosts.list(true)
  expect(list).toHaveBeenCalledTimes(2)
  expect(list).toHaveBeenLastCalledWith(true)
  mine.resolve([])
  await choices
  expect(await personal).toEqual([])
  expect(schedules.hosts).toEqual([])
  expect((await all).length).toBeGreaterThan(0)
  await hosts.list()
  expect(list).toHaveBeenCalledTimes(3)
})

it('discards the previous connection even if the client object is reused', async () => {
  const { session, client, list, hosts } = setup()
  const slow = Promise.withResolvers<HostView[]>()
  list.mockReturnValueOnce(slow.promise)
  const previous = hosts.list()
  session.transport = null
  session.transport = client
  const next = hosts.list()
  slow.resolve([])
  await expect(previous).rejects.toThrow('Not connected')
  expect((await next).length).toBeGreaterThan(0)
  expect(list).toHaveBeenCalledTimes(2)
})

it('refreshes after a mutation and lets later readers join the replacement', async () => {
  const { list, hosts } = setup()
  const earlier = Promise.withResolvers<HostView[]>()
  const current = Promise.withResolvers<HostView[]>()
  list.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(current.promise)
  const previous = hosts.list(true)
  const update = hosts.list(true, { force: true })
  earlier.resolve([])
  await previous
  const joined = hosts.list(true)
  current.resolve([])
  await Promise.all([update, joined])
  expect(list).toHaveBeenCalledTimes(2)
})

it('applies away selection and deletion to the current host directory', async () => {
  const { session, hosts } = setup()
  const [host] = await hosts.list()
  const { id } = host!
  await hosts.setAwayHost({ hostId: id })
  expect(await hosts.list()).toContainEqual(expect.objectContaining({ id, awayHost: true }))
  const original = session.transport!
  session.transport = markRaw(new MockTransport())
  await hosts.deleteAgentHost({ id })
  expect(await hosts.list()).not.toContainEqual(expect.objectContaining({ id }))
  expect(await original.hosts().list()).toContainEqual(expect.objectContaining({ id }))
})
