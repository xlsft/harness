import { bindOperations } from '~/lib/operations'
import { createPinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it, vi } from 'vitest'
import { DeviceAuthService } from '~/gen/harness/auth/v1/auth_pb'
import { useAccountStore } from '~/stores/account.store'
import { useSessionStore } from '~/stores/session.store'
import { useVcsStore } from '~/stores/vcs.store'
import { MockTransport } from '~~/test/fixtures/transport'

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
  const first = vi.spyOn(session.transport.rpc(DeviceAuthService), 'getMe')
  await account.me()
  expect(vcs.connected).toBe(true)
  session.transport = markRaw(new MockTransport())
  const second = vi.spyOn(session.transport.rpc(DeviceAuthService), 'getMe')
  useSessionStore(createPinia())
  await account.me()
  expect(first).toHaveBeenCalledOnce()
  expect(second).toHaveBeenCalledOnce()
  session.transport = null
  expect(account.connected).toBe(false)
  expect(vcs.connected).toBe(false)
})

it('exposes only named operations and keeps the current receiver and synchronous result', () => {
  const service = {
    base: 2,
    add(value: number, scale = 1) {
      return this.base + value * scale
    },
    clear() { this.base = 0 }
  }
  let active = service
  const actions = bindOperations(() => active, ['add'])
  expect(Object.keys(actions)).toEqual(['add'])
  const { add } = actions
  expect(add(3)).toBe(5)
  active = { ...service, base: 10 }
  expect(add(3, 2)).toBe(16)
})
