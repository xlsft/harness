import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { MockHostsApi } from '~/lib/hosts/mock'
import { useHostSettings } from '~/composables/hosts/useHostSettings'
import { useHostsStore } from '~/stores/hosts.store'

function setup() {
  setActivePinia(createPinia())
  const refresh = vi.fn()
  const hosts = useHostsStore()
  return { hosts, refresh, section: useHostSettings(refresh) }
}

it('retains a refused draft and resets it before refreshing the host list on success', async () => {
  const { hosts, refresh, section } = setup()
  const reset = vi.fn()
  const input = { name: 'builder', team: false, groupId: '', maxSessions: 4, maxSessionsPerUser: 0, allowedRepositories: [] }
  const create = vi.spyOn(hosts, 'create').mockRejectedValueOnce(new Error('[invalid_argument] Invalid name'))
  await section.create(input, reset)
  expect(section.error.value).toBe('Invalid name')
  expect(reset).not.toHaveBeenCalled()
  expect(refresh).not.toHaveBeenCalled()
  const result = await new MockHostsApi().create(input)
  create.mockResolvedValueOnce(result)
  await section.create(input, reset)
  expect(section.token.value).toBe(result.deviceToken)
  expect(section.error.value).toBe('')
  expect(reset).toHaveBeenCalledBefore(refresh)
})

it('keeps removal confirmation and update failures scoped to the initiating section', async () => {
  const { hosts, section, refresh } = setup()
  const runners = useHostSettings(refresh)
  const remove = vi.spyOn(hosts, 'remove').mockResolvedValue(undefined)
  await section.remove('a')
  await runners.remove('a')
  expect(remove).not.toHaveBeenCalled()
  await runners.remove('a')
  expect(remove).toHaveBeenCalledExactlyOnceWith('a')
  expect(section.confirming.value).toBe('a')
  const update = vi.spyOn(hosts, 'update').mockRejectedValue(new Error('Not permitted'))
  await section.setLimit('a', 'maxSessionsPerUser', '')
  expect(update).toHaveBeenCalledWith('a', { maxSessionsPerUser: 0 })
  expect(section.error.value).toBe('Not permitted')
  expect(runners.error.value).toBe('')
  expect(refresh).toHaveBeenCalledOnce()
})

it('registers only one machine while the token is outstanding and releases the lock afterwards', async () => {
  const { hosts, section, refresh } = setup()
  const input = { name: 'builder', team: false, groupId: '', maxSessions: 4, maxSessionsPerUser: 0, allowedRepositories: [] }
  const result = await new MockHostsApi().create(input)
  const token = Promise.withResolvers<typeof result>()
  const create = vi.spyOn(hosts, 'create').mockReturnValueOnce(token.promise).mockResolvedValue(result)
  const reset = vi.fn()
  const first = section.create(input, reset)
  await section.create(input, reset)
  expect(create).toHaveBeenCalledOnce()
  token.resolve(result)
  await first
  expect(reset).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledOnce()
  await section.create(input, reset)
  expect(create).toHaveBeenCalledTimes(2)
})
