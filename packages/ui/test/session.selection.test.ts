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
  await store.openLinked('next', 'work')
  read.resolve(undefined)
  await first
  expect(open.mock.calls).toEqual([['next']])
  store.$dispose()
})

it.each(['replace', 'dispose'])('retires pending work links on %s', async (operation) => {
  const { store, open, read } = setup()
  const first = store.openLinked('work', 'work')
  if (operation === 'replace') store.transport = new MockTransport()
  else store.$dispose()
  read.resolve(undefined)
  await first
  expect(open).not.toHaveBeenCalled()
  if (operation === 'replace') store.$dispose()
})
