import { expect, it, vi } from 'vitest'
import { createSharedRead } from '~/lib/sharedRead'

it('keeps the replacement in flight even when the obsolete request fails', async () => {
  const first = Promise.withResolvers<number>()
  const next = Promise.withResolvers<number>()
  const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise).mockResolvedValue(3)
  const shared = createSharedRead(load)
  const old = shared.read()
  const current = shared.read({ force: true })
  first.reject(new Error('obsolete'))
  await expect(old).rejects.toThrow('obsolete')
  const joined = shared.read()
  expect(load).toHaveBeenCalledTimes(2)
  next.resolve(2)
  expect(await Promise.all([current, joined])).toEqual([2, 2])
  expect(await shared.read()).toBe(3)
})
