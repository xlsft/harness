import { effectScope } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useUserDirectory } from '~/composables/users/useUserDirectory'
import { MockUsersApi } from '~/lib/users/mock'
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
