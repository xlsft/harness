import { effectScope } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useUserDirectory } from '~/composables/users/useUserDirectory'
import { MockUsersApi } from '~~/test/fixtures/settings/users'
import type { UserView } from '~/lib/users/types'

function setup() {
  vi.useFakeTimers()
  const list = vi.fn<(query: string) => Promise<UserView[]>>()
  vi.stubGlobal('useUsersStore', () => ({ list }))
  const scope = effectScope()
  return { scope, list, directory: scope.run(useUserDirectory)! }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('ignores stale results even before the new search starts', async () => {
  const accounts = await new MockUsersApi().list()
  expect(accounts.length).toBeGreaterThan(0)
  const { list, directory, scope } = setup()
  const initial = Promise.withResolvers<UserView[]>()
  list.mockReturnValueOnce(initial.promise).mockResolvedValueOnce(accounts.slice(0, 1))
  const request = directory.load()
  directory.query.value = 'a'
  directory.query.value = 'ab'
  initial.resolve(accounts)
  await request
  expect(directory.users.value).toEqual([])
  await vi.runAllTimersAsync()
  expect(list.mock.calls).toEqual([[''], ['ab']])
  expect(directory.users.value).toEqual(accounts.slice(0, 1))
  scope.stop()
})

it('discards late failures and cancels queued lookups on disposal', async () => {
  const { list, directory, scope } = setup()
  const stale = Promise.withResolvers<UserView[]>()
  list.mockReturnValueOnce(stale.promise).mockResolvedValueOnce([])
  const request = directory.load()
  directory.query.value = 'new'
  await directory.load()
  stale.reject(new Error('Old error'))
  await request
  expect(directory.searchError.value).toBeUndefined()
  directory.query.value = 'next'
  scope.stop()
  await vi.runAllTimersAsync()
  await directory.load()
  expect(list).toHaveBeenCalledTimes(2)
})

it('keeps accepted row changes when an older list settles and respects later server updates', async () => {
  const accounts = await new MockUsersApi().list()
  const { list, directory, scope } = setup()
  const prior = Promise.withResolvers<UserView[]>()
  list.mockResolvedValueOnce(accounts).mockReturnValueOnce(prior.promise).mockResolvedValueOnce(accounts)
  await directory.load()
  const reload = directory.load()
  const updated = { ...accounts[0]!, role: 'billing' }
  directory.replace(updated)
  prior.resolve(accounts.slice(0, 1))
  await reload
  expect(directory.users.value).toEqual([updated])
  await directory.load()
  expect(directory.users.value).toEqual(accounts)
  scope.stop()
})

it('joins overlapping reads but starts a new search after an account mutation', async () => {
  const { list, directory, scope } = setup()
  const prior = Promise.withResolvers<UserView[]>()
  list.mockReturnValueOnce(prior.promise).mockResolvedValue([])
  const first = directory.load()
  const second = directory.load()
  expect(list).toHaveBeenCalledOnce()
  await directory.refresh()
  expect(list).toHaveBeenCalledTimes(2)
  prior.resolve(await new MockUsersApi().list())
  await Promise.all([first, second])
  expect(directory.users.value).toEqual([])
  scope.stop()
})
