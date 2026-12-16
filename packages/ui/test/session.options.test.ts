import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { AcpModelsStatus } from '~/gen/harness/agent/v1/acp_pb'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

async function setup() {
  const store = useSessionStore(createPinia())
  store.transport = new MockTransport({ tick: 0 })
  await store.refreshAcpAgents()
  const list = vi.spyOn(store.transport.rpc(AgentService), 'listAcpAgents')
  const agent = store.acpAgents.find(agent => agent.modelsStatus === AcpModelsStatus.OK)!
  return { store, list, probing: { ...agent, modelsStatus: AcpModelsStatus.PROBING } }
}

describe('session model probes', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('coalesces probe updates and stops reading the cache when the model list settles', async () => {
    const { store, list, probing } = await setup()
    vi.useFakeTimers()
    store.putAcpAgent(probing)
    store.putAcpAgent(probing)
    expect(store.acpAgents.filter(agent => agent.id === probing.id)).toEqual([probing])

    await vi.runOnlyPendingTimersAsync()
    expect(list).toHaveBeenCalledExactlyOnceWith({ cachedOnly: true })
    expect(store.acpAgents.find(agent => agent.id === probing.id)?.modelsStatus).toBe(AcpModelsStatus.OK)
    expect(vi.getTimerCount()).toBe(0)
    store.$dispose()
  })

  it('cancels only the disposed store’s pending probe', async () => {
    const first = await setup()
    const second = await setup()
    vi.useFakeTimers()
    first.store.putAcpAgent(first.probing)
    second.store.putAcpAgent(second.probing)
    first.store.$dispose()

    await vi.runOnlyPendingTimersAsync()
    expect(first.list).not.toHaveBeenCalled()
    expect(second.list).toHaveBeenCalledExactlyOnceWith({ cachedOnly: true })
    second.store.$dispose()
  })
})

describe('session option snapshots', () => {
  it('keeps a newer model catalog when a slow focus refresh finishes last', async () => {
    const { store } = await setup()
    const transport = store.transport!
    const models = await transport.listModels()
    expect(models.length).toBeGreaterThan(0)
    const pending = Promise.withResolvers<typeof models>()
    vi.spyOn(transport, 'listModels').mockReturnValueOnce(pending.promise).mockResolvedValueOnce(models)
    const slow = store.refreshModels()
    await store.refreshModels()
    pending.resolve([])
    await slow
    expect(store.models).toEqual(models)
    store.$dispose()
  })

  it('discards a cached agent list from the previous transport', async () => {
    const { store, list } = await setup()
    const previous = store.acpAgents
    const response = await store.transport!.rpc(AgentService).listAcpAgents({})
    list.mockResolvedValueOnce({ ...response, agents: [] })
    const slow = store.refreshAcpAgents({ cachedOnly: true })
    store.transport = new MockTransport({ tick: 0 })
    expect(await slow).toBeUndefined()
    expect(store.acpAgents).toBe(previous)
    store.$dispose()
  })

  it('cannot apply an in-flight permission policy after disposal', async () => {
    const { store } = await setup()
    const apply = vi.spyOn(store, 'applyModes')
    const pending = store.refreshModes()
    store.$dispose()
    await pending
    expect(apply).not.toHaveBeenCalled()
  })
})
