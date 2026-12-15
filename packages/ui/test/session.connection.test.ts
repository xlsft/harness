import { createPinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setObjectTicketSource } from '~/lib/session/objects'
import { useSessionStore } from '~/stores/session.store'
import { useSshStore } from '~/stores/ssh.store'
import { ConnectTransport } from '~~/modules/rpc/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const pinia = createPinia()
  const store = useSessionStore(pinia)
  const ssh = useSshStore(pinia)
  const transport = new MockTransport({ tick: 0 })
  const device = vi.spyOn(store, 'refreshDeviceSettings').mockResolvedValue(undefined)
  const agents = vi.spyOn(store, 'refreshAcpAgents').mockResolvedValue(undefined)
  return { store, transport, ssh, device, agents }
}

beforeEach(() => {
  vi.stubGlobal('useRuntimeConfig', () => ({ public: {} }))
})

afterEach(() => {
  setObjectTicketSource(null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('waits for the initial list before loading device settings or ACP agents', async () => {
  const { store, transport, ssh, device, agents } = setup()
  const attached = vi.spyOn(ssh, 'attach')
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof transport.listSessions>>>()
  const started = Promise.withResolvers<undefined>()
  const sessions = await transport.listSessions()
  const init = await transport.initialize()
  vi.spyOn(transport, 'listSessions').mockImplementation(() => {
    started.resolve(undefined)
    return pending.promise
  })
  const connecting = store.init(transport)
  await started.promise
  expect(attached).toHaveBeenCalledWith(transport.ssh())
  expect(store.userEmail).toBe(init.userEmail)
  expect(store.models).toEqual(await transport.listModels())
  expect(store.ready).toBe(false)
  expect(device).not.toHaveBeenCalled()
  expect(agents).not.toHaveBeenCalled()

  pending.resolve(sessions)
  await connecting
  expect(store.ready).toBe(true)
  expect(store.order).toEqual(sessions.map(item => item.id))
  expect(device).toHaveBeenCalledOnce()
  expect(agents).toHaveBeenCalledOnce()
  await store.init(new MockTransport({ tick: 0 }))
  expect(store.transport).toBe(transport)
  expect(attached).toHaveBeenCalledOnce()
  store.$dispose()
})

it('reports an initialization failure without starting background work', async () => {
  const { store, transport, device, agents } = setup()
  vi.spyOn(transport, 'initialize').mockRejectedValue(new Error('offline'))
  await store.init(transport)
  expect(store.error).toBe('offline')
  expect(store.ready).toBe(false)
  expect(device).not.toHaveBeenCalled()
  expect(agents).not.toHaveBeenCalled()
  store.$dispose()
})

it('attaches a web-only transport without starting session initialization', () => {
  const { store, ssh } = setup()
  const attached = vi.spyOn(ssh, 'attach')
  store.connectWeb('https://console.example.test')
  expect(store.transport).toBeInstanceOf(ConnectTransport)
  expect(store.ready).toBe(false)
  expect(attached).not.toHaveBeenCalled()
  store.$dispose()
})

it('delegates reconnect to the local SSH store and exposes failure to the host bar', async () => {
  const { store, ssh } = setup()
  const reconnect = vi.spyOn(ssh, 'reconnect').mockRejectedValue(new Error('host unavailable'))
  await store.reconnectSshHost()
  expect(reconnect).toHaveBeenCalledOnce()
  expect(store.error).toBe('host unavailable')
  store.$dispose()
})
