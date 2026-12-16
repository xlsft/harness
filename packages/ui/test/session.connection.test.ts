import { SshHostService } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { objectUrl, setObjectTicketSource } from '~/lib/session/objects'
import { useSessionStore } from '~/stores/session.store'
import { useSshStore } from '~/stores/ssh.store'
import { ConnectTransport } from '~~/modules/rpc/runtime'
import { MockTransport } from '~~/test/fixtures/transport'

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
  expect(attached).toHaveBeenCalledWith(transport.rpc(SshHostService))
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

it('uses one handshake for startup and fetches a fresh catalog on demand', async () => {
  const { store, transport } = setup()
  const client = new ConnectTransport('https://agent.example.test')
  const init = await transport.initialize()
  const initialize = vi.spyOn(client, 'initialize')
    .mockResolvedValueOnce({ ...init, models: [], modelIds: ['initial'] })
    .mockResolvedValue({ ...init, models: [], modelIds: ['updated'] })
  vi.spyOn(client, 'listSessions').mockResolvedValue([])
  await store.init(client)
  expect(initialize).toHaveBeenCalledOnce()
  expect(store.models.map(model => model.id)).toEqual(['initial'])

  await store.refreshModels()
  expect(initialize).toHaveBeenCalledTimes(2)
  expect(store.models.map(model => model.id)).toEqual(['updated'])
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

it('does not initialize a replacement client with the previous identity', async () => {
  const { store, transport, device, agents } = setup()
  const replacement = new MockTransport({ tick: 0 })
  const models = vi.spyOn(replacement, 'listModels')
  const pending = store.init(transport)
  store.transport = replacement
  await pending
  expect(store.userEmail).toBe('')
  expect(models).not.toHaveBeenCalled()
  expect(store.ready).toBe(false)
  expect(device).not.toHaveBeenCalled()
  expect(agents).not.toHaveBeenCalled()
  store.$dispose()
})

it('ignores an initialization failure after the client has changed', async () => {
  const { store, transport } = setup()
  vi.spyOn(transport, 'initialize').mockRejectedValue(new Error('old connection'))
  const pending = store.init(transport)
  store.transport = new MockTransport({ tick: 0 })
  await pending
  expect(store.error).toBe('')
  store.$dispose()
})

it('discards a model catalog received after store disposal', async () => {
  const { store, transport } = setup()
  const models = await transport.listModels()
  const sessions = vi.spyOn(transport, 'listSessions')
  vi.spyOn(transport, 'listModels').mockImplementationOnce(async () => {
    store.$dispose()
    return models
  })
  await store.init(transport)
  expect(store.models).toEqual([])
  expect(sessions).not.toHaveBeenCalled()
  expect(store.ready).toBe(false)
})

it('does not start background work if the client changes during the first session list', async () => {
  const { store, transport, device, agents } = setup()
  vi.spyOn(transport, 'listSessions').mockImplementationOnce(async () => {
    store.transport = new MockTransport({ tick: 0 })
    return []
  })
  await store.init(transport)
  expect(store.ready).toBe(false)
  expect(device).not.toHaveBeenCalled()
  expect(agents).not.toHaveBeenCalled()
  store.$dispose()
})

it.each(['replace', 'dispose'])('retires object URLs when the owning client leaves (%s)', async (action) => {
  const { store, transport } = setup()
  vi.spyOn(transport, 'createObjectTicket').mockResolvedValue({
    available: true, ticket: 'local', expiresAt: '2099-01-01T00:00:00Z', baseUrl: 'https://client.test'
  })
  await store.init(transport)
  const image = { sha256: 'ab'.repeat(32) }
  expect(objectUrl(image)).toContain('ticket=local')
  if (action === 'replace') store.connectWeb('https://console.example.test')
  else store.$dispose()
  expect(objectUrl(image)).toBe('')
  if (action === 'replace') store.$dispose()
})

it('does not retire a newer window’s ticket when disposing a previous store', async () => {
  const first = setup()
  await first.store.init(first.transport)
  const next = setup()
  vi.spyOn(next.transport, 'createObjectTicket').mockResolvedValue({
    available: true, ticket: 'next', expiresAt: '2099-01-01T00:00:00Z', baseUrl: 'https://next.test'
  })
  await next.store.init(next.transport)
  first.store.$dispose()
  expect(objectUrl({ sha256: 'ab'.repeat(32) })).toContain('ticket=next')
  next.store.$dispose()
})

it('stays disconnected without a configured endpoint or injected transport', async () => {
  const { store, device, agents } = setup()
  await store.init()
  expect(store.transport).toBeNull()
  expect(store.ready).toBe(false)
  expect(store.error).toContain('endpoint')
  expect(device).not.toHaveBeenCalled()
  expect(agents).not.toHaveBeenCalled()
  store.$dispose()
})
