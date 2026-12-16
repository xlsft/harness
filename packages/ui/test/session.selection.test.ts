import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const store = useSessionStore(createPinia())
  store.transport = new MockTransport()
  const read = Promise.withResolvers<Awaited<ReturnType<typeof store.refreshList>>>()
  vi.spyOn(store, 'refreshList').mockReturnValueOnce(read.promise).mockResolvedValue(undefined)
  const open = vi.spyOn(store, 'open').mockImplementation(() => {})
  return { store, open, read }
}

it('keeps the latest linked selection when list reads finish out of order', async () => {
  const { store, open, read } = setup()
  const first = store.openLinked('first', 'work')
  expect(await store.openLinked('next', 'work')).toBe(true)
  read.resolve(undefined)
  expect(await first).toBe(false)
  expect(open.mock.calls).toEqual([['next']])
  store.$dispose()
})

it.each(['replace', 'dispose'])('retires pending work links on %s', async (operation) => {
  const { store, open, read } = setup()
  const first = store.openLinked('work', 'work')
  if (operation === 'replace') store.transport = new MockTransport()
  else store.$dispose()
  read.resolve(undefined)
  expect(await first).toBe(false)
  expect(open).not.toHaveBeenCalled()
  if (operation === 'replace') store.$dispose()
})

it('leaves the current session alone when the comparison closes during a refresh', async () => {
  const { store, open, read } = setup()
  const comparison = new AbortController()
  const selection = store.openLinked('old', 'work', comparison.signal)
  comparison.abort()
  read.resolve(undefined)
  expect(await selection).toBe(false)
  expect(open).not.toHaveBeenCalled()
  store.$dispose()
})

it('retires an outstanding selection if the same client reconnects', async () => {
  const { store, open, read } = setup()
  const client = store.transport
  const request = store.openLinked('old', 'work')
  store.transport = null
  store.transport = client
  read.resolve(undefined)
  expect(await request).toBe(false)
  expect(open).not.toHaveBeenCalled()
  store.$dispose()
})
