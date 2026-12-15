import { createPinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it, vi } from 'vitest'
import { useAccountStore } from '~/stores/account.store'
import { useSessionStore } from '~/stores/session.store'
import { useVcsStore } from '~/stores/vcs.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

it('resolves the current transport of the original window on every domain call', async () => {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  const account = useAccountStore(pinia)
  const vcs = useVcsStore(pinia)
  expect(account.connected).toBe(false)
  expect(() => account.me()).toThrow('Not connected')
  await expect(vcs.draftPullRequest('s')).rejects.toThrow('not connected to a client')
  await vcs.setPrMonitor('s', true)

  session.transport = markRaw(new MockTransport())
  const first = vi.spyOn(session.transport.account(), 'me')
  await account.me()
  expect(vcs.connected).toBe(true)
  session.transport = markRaw(new MockTransport())
  const second = vi.spyOn(session.transport.account(), 'me')
  useSessionStore(createPinia())
  await account.me()
  expect(first).toHaveBeenCalledOnce()
  expect(second).toHaveBeenCalledOnce()
  session.transport = null
  expect(account.connected).toBe(false)
  expect(vcs.connected).toBe(false)
})
