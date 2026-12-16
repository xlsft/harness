import { create } from '@bufbuild/protobuf'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { SetAcpModeResponseSchema } from '~/gen/harness/agent/v1/acp_pb'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import { MockTransport } from '~~/test/fixtures/transport'
import { MODELS } from '~~/test/fixtures/session/scenario'
import type { SessionPatch } from '~~/modules/rpc/runtime/types'
import { useSessionStore } from '~/stores/session.store'

// The store against the mock transport; `failing` makes the client refuse user-state changes.
async function setup() {
  setActivePinia(createPinia())
  const store = useSessionStore()
  const transport = new MockTransport({ tick: 0 })
  const calls: { id: string, patch: SessionPatch }[] = []
  let failing = false
  const update = transport.updateSession.bind(transport)
  transport.updateSession = async (id, patch) => {
    calls.push({ id, patch })
    if (failing) throw new Error('harness server unreachable; nothing was changed')
    return update(id, patch)
  }
  const del = transport.deleteSession.bind(transport)
  transport.deleteSession = async (id) => {
    if (failing) throw new Error('harness server unreachable; nothing was changed')
    return del(id)
  }
  store.transport = transport
  const list = await transport.listSessions()
  for (const info of list) store.sessions[info.id] = createSessionState(info.id, sessionMeta(info))
  store.order = list.map(i => i.id)
  return { store, transport, calls, fail: (on: boolean) => (failing = on) }
}

describe('session user state', () => {
  let ctx: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => {
    ctx = await setup()
  })

  it('pins, marks unread and renames through the client', async () => {
    const { store, calls, transport } = ctx
    await store.setPinned('s-proto', true)
    await store.setUnread('s-proto', true)
    await store.rename('s-proto', '  Proto contracts ')
    expect(calls.map(c => c.patch)).toEqual([{ pinned: true }, { unread: true }, { title: 'Proto contracts' }])
    expect(store.sessions['s-proto']!.meta).toMatchObject({ pinned: true, unread: true, title: 'Proto contracts' })
    // The state comes back from the client, not from this browser.
    const listed = (await transport.listSessions()).find(i => i.id === 's-proto')!
    expect(listed).toMatchObject({ pinned: true, unread: true, title: 'Proto contracts' })
    // An empty or unchanged title is not sent.
    await store.rename('s-proto', '   ')
    await store.rename('s-proto', 'Proto contracts')
    expect(calls).toHaveLength(3)
  })

  it('rolls an optimistic change back when the client refuses it', async () => {
    const { store, fail } = ctx
    fail(true)
    const p = store.setPinned('s-tui', true)
    expect(store.sessions['s-tui']!.meta.pinned).toBe(true)
    await expect(p).rejects.toThrow(/unreachable/)
    expect(store.sessions['s-tui']!.meta.pinned).toBe(false)
    await expect(store.rename('s-tui', 'Other')).rejects.toThrow()
    expect(store.sessions['s-tui']!.meta.title).toBe('TUI on charm.land')
  })

  it('archives (hidden from the list, unpinned) and unarchives', async () => {
    const { store, transport } = ctx
    await store.setPinned('s-import', true)
    store.currentId = 's-import'
    await store.archive('s-import')
    expect(store.currentId).toBe('')
    expect(store.sessionList.map(s => s.meta.id)).not.toContain('s-import')
    expect(store.sessions['s-import']!.meta).toMatchObject({ archived: true, pinned: false })
    expect((await transport.listSessions()).map(i => i.id)).not.toContain('s-import')
    await store.updateSession('s-import', { archived: false })
    expect(store.sessionList.map(s => s.meta.id)).toContain('s-import')
  })

  it('deletes a session, and brings it back when the client refuses', async () => {
    const { store, transport, fail } = ctx
    const before = [...store.order]
    fail(true)
    await expect(store.deleteSession('s-s6')).rejects.toThrow()
    expect(store.order).toEqual(before)
    fail(false)
    await store.deleteSession('s-s6')
    expect(store.order).not.toContain('s-s6')
    expect(store.sessions['s-s6']).toBeUndefined()
    expect((await transport.listSessions()).map(i => i.id)).not.toContain('s-s6')
  })

  it('marks a session unread when a turn finishes while another one is open, and read when opened', async () => {
    const { store, calls } = ctx
    store.open('s-client-loop')
    store.open('s-referral')
    await store.send('s-client-loop', 'hello')
    await waitFor(() => store.sessions['s-client-loop']!.meta.unread)
    expect(calls.some(c => c.id === 's-client-loop' && c.patch.unread === true)).toBe(true)
    store.open('s-client-loop')
    await waitFor(() => !store.sessions['s-client-loop']!.meta.unread)
    expect(calls.at(-1)).toEqual({ id: 's-client-loop', patch: { unread: false } })
  })
})

describe('unavailable session models', () => {
  let ctx: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => {
    ctx = await setup()
    ctx.store.models = MODELS.map(m => ({ ...m }))
  })

  it('leaves an available model alone and synchronizes the default when opening a missing one', async () => {
    const { store, transport } = ctx
    const setModel = vi.spyOn(transport, 'setModel')
    await store.reconcileModel('s-proto')
    expect(setModel).not.toHaveBeenCalled()

    store.sessions['s-proto']!.meta.model = 'removed-model'
    store.defaultModel = 'gpt-6.1-sol'
    store.open('s-proto')
    await waitFor(() => store.sessions['s-proto']!.meta.model === 'gpt-6.1-sol')
    expect(setModel).toHaveBeenCalledWith('s-proto', 'gpt-6.1-sol', undefined)
    expect((await transport.listSessions()).find(s => s.id === 's-proto')?.model).toBe('gpt-6.1-sol')
  })

  it('uses the first online model when the current and default models are offline', async () => {
    const { store, transport } = ctx
    store.sessions['s-proto']!.meta.model = 'offline-current'
    store.defaultModel = 'offline-default'
    store.models = [
      { id: 'offline-current', provider: 'local', contextWindow: 0, price: '', offline: true },
      { id: 'offline-default', provider: 'local', contextWindow: 0, price: '', offline: true },
      { id: 'first-online', provider: 'server', contextWindow: 0, price: '' },
      { id: 'second-online', provider: 'server', contextWindow: 0, price: '' }
    ]
    const setModel = vi.spyOn(transport, 'setModel')
    await store.reconcileModel('s-proto')
    expect(store.sessions['s-proto']!.meta.model).toBe('first-online')
    expect(setModel).toHaveBeenCalledWith('s-proto', 'first-online', undefined)
  })

  it('rolls a rejected fallback back to the unavailable session model', async () => {
    const { store, transport } = ctx
    store.sessions['s-proto']!.meta.model = 'removed-model'
    store.defaultModel = 'gpt-6.1-sol'
    vi.spyOn(transport, 'setModel').mockRejectedValue(new Error('model switch refused'))
    await store.reconcileModel('s-proto')
    expect(store.sessions['s-proto']!.meta.model).toBe('removed-model')
    expect(store.error).toBe('model switch refused')
  })

  it('keeps a later manual choice when an earlier model switch is rejected', async () => {
    const { store, transport } = ctx
    let refuse!: (err: Error) => void
    const setModel = vi.spyOn(transport, 'setModel')
      .mockImplementationOnce(() => new Promise<void>((_, reject) => { refuse = reject }))
      .mockResolvedValueOnce()
    const earlier = store.setModel('s-proto', 'gpt-6.1-sol')
    await store.setModel('s-proto', 'qwen3-coder')
    refuse(new Error('first switch refused'))
    await earlier
    expect(store.sessions['s-proto']!.meta.model).toBe('qwen3-coder')
    expect(setModel).toHaveBeenCalledTimes(2)
  })

  it('does nothing with an empty catalog and recovers when refresh finds a model', async () => {
    const { store, transport } = ctx
    const id = 's-proto'
    store.currentId = id
    store.sessions[id]!.meta.model = 'removed-model'
    store.models = []
    store.defaultModel = 'new-default'
    const setModel = vi.spyOn(transport, 'setModel')
    transport.listModels = async () => []
    await store.refreshModels()
    expect(setModel).not.toHaveBeenCalled()
    expect(store.sessions[id]!.meta.model).toBe('removed-model')

    transport.listModels = async () => [{ id: 'new-default', provider: 'server', contextWindow: 0, price: '' }]
    await store.refreshModels()
    expect(setModel).toHaveBeenCalledWith(id, 'new-default', undefined)
    expect(store.sessions[id]!.meta.model).toBe('new-default')
  })

  it('never applies the server catalog fallback to an ACP session', async () => {
    const { store, transport } = ctx
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp' })
    store.sessions[id]!.meta.model = 'agent-model-not-in-server-catalog'
    const setModel = vi.spyOn(transport, 'setModel')
    await store.reconcileModel(id)
    expect(setModel).not.toHaveBeenCalled()
    expect(store.sessions[id]!.meta.model).toBe('agent-model-not-in-server-catalog')
  })
})

describe('sessions of other machines', () => {
  const REMOTE = 's-relay-backoff'
  let ctx: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => {
    ctx = await setup()
  })

  it('reads a remote session again on every open: its stream ends after the server transcript', async () => {
    const { store } = ctx
    expect(store.sessions[REMOTE]!.meta).toMatchObject({ remote: true, deviceName: 'workstation', deviceOnline: true, remoteControllable: false })
    store.open(REMOTE)
    await waitFor(() => !store.unsubscribers[REMOTE])
    const items = store.sessions[REMOTE]!.items.length
    expect(items).toBeGreaterThan(0)
    store.open('s-proto')
    store.open(REMOTE)
    await waitFor(() => !store.unsubscribers[REMOTE] && store.sessions[REMOTE]!.items.length > 0)
    expect(store.sessions[REMOTE]!.items).toHaveLength(items)
    expect(store.error).toBe('')
  })

  it('never marks a remote session unread from here, and drives it only while it is remote-controllable', async () => {
    const { store, transport, calls } = ctx
    store.sessions[REMOTE]!.meta.status = 'working'
    await store.refreshList()
    expect(calls.some(c => c.id === REMOTE)).toBe(false)

    store.continueRemotely(REMOTE)
    expect(store.remoteControl[REMOTE]).toBeUndefined()
    store.open(REMOTE)
    await waitFor(() => !store.unsubscribers[REMOTE])
    // The list poll says it is now open on its machine.
    store.sessions[REMOTE]!.meta.remoteControllable = true
    const subscribe = vi.spyOn(transport, 'subscribe')
    store.continueRemotely(REMOTE)
    expect(store.remoteControl[REMOTE]).toBe(true)
    // The snapshot is replaced by a new stream (the relay's, on a real client).
    expect(subscribe).toHaveBeenCalledWith(REMOTE, 0, expect.anything())
  })

  it('continues a remote session here as a fork of its transcript', async () => {
    const { store, transport } = ctx
    const create = vi.spyOn(transport, 'createSession')
    await store.createSession({ cwd: '~/Projects/xlsft/harness', forkOf: REMOTE })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ cwd: '~/Projects/xlsft/harness', resumeSessionId: REMOTE, fork: true }))
  })
})

async function waitFor(cond: () => boolean, ms = 3000) {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise(r => setTimeout(r, 5))
  }
}

describe('the session store and ACP agents', () => {
  it('lists the agents, and starts a session on one', async () => {
    const { store } = await setup()
    await store.refreshAcpAgents()
    expect(store.acpLoaded).toBe(true)
    expect(store.acpSwitchRefusal).toBe('Start a new session to use this agent')
    expect(store.acpAgents.filter(a => a.selectable).map(a => a.id)).toEqual(['codex-acp'])
    const id = await store.createSession({ cwd: '/tmp/p', model: 'gpt-5.2', engine: 'acp:codex-acp', acpModeId: 'read-only' })
    const meta = store.sessions[id]!.meta
    expect(meta.engine).toBe('acp:codex-acp')
    expect(meta.acp?.currentModelId).toBe('gpt-5.2')
    expect(meta.acp?.currentModeId).toBe('read-only')
    expect(meta.unsupported).toEqual(expect.arrayContaining(['rewind', 'fork', 'side_chat', 'worktree', 'shell_commands']))
    expect(meta.unsupported).not.toContain('effort')
  })

  it('shows an agent\'s effort level at once and takes it back when the client refuses', async () => {
    const { store } = await setup()
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp', acpEffortId: 'deep' })
    expect(store.sessions[id]!.meta.acp?.currentEffortId).toBe('deep')
    await store.setAcpEffort(id, 'quick')
    expect(store.sessions[id]!.meta.acp?.currentEffortId).toBe('quick')
    await store.setAcpEffort(id, 'medium')
    expect(store.sessions[id]!.meta.acp?.currentEffortId).toBe('quick')
    expect(store.error).toMatch(/no effort level "medium"/)
  })

  it('retains the new effort if an earlier model switch fails', async () => {
    const { store, transport } = await setup()
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp', acpEffortId: 'deep' })
    const { model, acp } = store.sessions[id]!.meta
    const request = Promise.withResolvers<never>()
    vi.spyOn(transport, 'setModel').mockReturnValueOnce(request.promise)
    vi.spyOn(transport, 'setEffort').mockResolvedValueOnce(undefined)

    const pending = store.setModel(id, 'alternate')
    await store.setAcpEffort(id, 'quick')
    request.reject(new Error('Model refused'))
    await pending

    expect(store.sessions[id]!.meta.model).toBe(model)
    expect(store.sessions[id]!.meta.acp).toMatchObject({ currentModelId: acp!.currentModelId, currentEffortId: 'quick' })
  })

  it('keeps a confirmed effort change when an earlier mode change fails', async () => {
    const { store, transport } = await setup()
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp', acpModeId: 'auto', acpEffortId: 'deep' })
    const mode = Promise.withResolvers<never>()
    vi.spyOn(transport.rpc(AgentService), 'setAcpMode').mockReturnValueOnce(mode.promise)
    vi.spyOn(transport, 'setEffort').mockResolvedValueOnce(undefined)

    const pending = store.setAcpMode(id, 'read-only')
    await store.setAcpEffort(id, 'quick')
    mode.reject(new Error('Mode refused'))
    await pending

    expect(store.sessions[id]!.meta.acp).toMatchObject({ currentModeId: 'auto', currentEffortId: 'quick' })
    expect(store.error).toBe('Mode refused')
  })

  it('keeps a confirmed mode change when an earlier effort change fails', async () => {
    const { store, transport } = await setup()
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp', acpModeId: 'auto', acpEffortId: 'deep' })
    const effort = Promise.withResolvers<never>()
    vi.spyOn(transport, 'setEffort').mockReturnValueOnce(effort.promise)
    vi.spyOn(transport.rpc(AgentService), 'setAcpMode').mockResolvedValueOnce(create(SetAcpModeResponseSchema))

    const pending = store.setAcpEffort(id, 'quick')
    await store.setAcpMode(id, 'read-only')
    effort.reject(new Error('Effort refused'))
    await pending

    expect(store.sessions[id]!.meta.acp).toMatchObject({ currentModeId: 'read-only', currentEffortId: 'deep' })
    expect(store.error).toBe('Effort refused')
  })

  it('does not roll a later mode selection back on an earlier refusal', async () => {
    const { store, transport } = await setup()
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp', acpModeId: 'auto' })
    const first = Promise.withResolvers<never>()
    vi.spyOn(transport.rpc(AgentService), 'setAcpMode').mockReturnValueOnce(first.promise)

    const pending = store.setAcpMode(id, 'read-only')
    await store.setAcpMode(id, 'full-access')
    first.reject(new Error('Mode refused'))
    await pending

    expect(store.sessions[id]!.meta.acp?.currentModeId).toBe('full-access')
  })

  it('shows a model or mode at once and takes it back when the client refuses', async () => {
    const { store } = await setup()
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp' })
    await store.setModel(id, 'gpt-5.2-mini', 'acp:codex-acp')
    expect(store.sessions[id]!.meta.acp?.currentModelId).toBe('gpt-5.2-mini')
    await store.setModel(id, 'somebody-elses')
    expect(store.sessions[id]!.meta.acp?.currentModelId).toBe('gpt-5.2-mini')
    expect(store.error).toMatch(/start a new session/)
    await store.setAcpMode(id, 'read-only')
    expect(store.sessions[id]!.meta.acp?.currentModeId).toBe('read-only')
    await store.setAcpMode(id, 'nope')
    expect(store.sessions[id]!.meta.acp?.currentModeId).toBe('read-only')
  })

  it('cycles the agent\'s own modes', async () => {
    const { store } = await setup()
    const id = await store.createSession({ cwd: '/tmp/p', engine: 'acp:codex-acp' })
    expect(store.sessions[id]!.meta.acp?.currentModeId).toBe('auto')
    store.cycleMode(id)
    await new Promise(r => setTimeout(r, 0))
    expect(store.sessions[id]!.meta.acp?.currentModeId).toBe('full-access')
  })
})
