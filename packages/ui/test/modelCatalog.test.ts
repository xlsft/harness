import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { useDeviceStore } from '~/stores/device.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { setObjectTicketSource } from '~/lib/session/objects'

afterEach(() => {
  setObjectTicketSource(null)
  vi.unstubAllGlobals()
})

it('keeps the newer session catalog after a delayed settings refresh', async () => {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  const device = useDeviceStore(pinia)
  const transport = new MockTransport({ tick: 0 })
  session.transport = transport
  const fresh = await transport.listModels()
  const pending = Promise.withResolvers<typeof fresh>()
  vi.spyOn(transport, 'listModels').mockReturnValueOnce(pending.promise).mockResolvedValueOnce(fresh)
  const old = device.refreshModels()
  await session.refreshModels()
  pending.resolve([])
  await old
  expect(session.models).toEqual(fresh)
  session.$dispose()
})

it('does not reconcile a session or overwrite settings when the startup catalog arrives last', async () => {
  vi.stubGlobal('useRuntimeConfig', () => ({ public: {} }))
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  const device = useDeviceStore(pinia)
  session.currentId = 'selected'
  const reconcile = vi.spyOn(session, 'reconcileModel')
  const transport = new MockTransport({ tick: 0 })
  const fresh = await transport.listModels()
  const started = Promise.withResolvers<undefined>()
  const pending = Promise.withResolvers<typeof fresh>()
  vi.spyOn(transport, 'listModels').mockImplementationOnce(() => {
    started.resolve(undefined)
    return pending.promise
  }).mockResolvedValueOnce(fresh)
  const connecting = session.init(transport)
  await started.promise
  await device.refreshModels()
  pending.resolve([])
  await connecting
  expect(session.ready).toBe(true)
  expect(session.models).toEqual(fresh)
  expect(reconcile).not.toHaveBeenCalled()
  session.$dispose()
})
