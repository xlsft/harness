import { create } from '@bufbuild/protobuf'
import { AgentService, SuggestFilesResponseSchema } from '~/gen/harness/agent/v1/agent_pb'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  const store = useSessionStore(createPinia())
  store.transport = new MockTransport({ tick: 0 })
  const subscribe = vi.spyOn(store, 'subscribe').mockImplementation(() => {})
  return { store, transport: store.transport, subscribe }
}

describe('session commands', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('registers inline output before dispatch and remembers the latest 200 commands for replay', async () => {
    const previous = Array.from({ length: 200 }, (_, i) => [`id-${i}`, { command: 'pwd', done: true }])
    let saved = JSON.stringify(Object.fromEntries(previous))
    vi.stubGlobal('localStorage', {
      getItem: () => saved,
      setItem: (_: string, value: string) => { saved = value }
    })
    const { store, transport, subscribe } = setup()
    const entry = { command: 'echo hello', done: false }
    vi.spyOn(transport, 'runShellCommand').mockImplementation(async (id, uuid, command) => {
      expect(subscribe).toHaveBeenCalledExactlyOnceWith(id)
      expect(store.inlineShells[uuid]).toEqual(entry)
      expect(command).toBe(entry.command)
      return uuid
    })
    const uuid = await store.runShell('s', ' echo hello ', { inline: true })
    const replay = useSessionStore(createPinia())
    expect(replay.inlineShells[uuid]).toEqual(entry)
    expect(replay.inlineShells['id-0']).toBeUndefined()
    expect(Object.keys(replay.inlineShells)).toHaveLength(200)
    const stop = vi.spyOn(transport, 'stopShellCommand').mockResolvedValue()
    await store.stopShell('s', uuid)
    expect(stop).toHaveBeenCalledExactlyOnceWith('s', uuid)
  })

  it('keeps inline output available in memory when persistence is blocked', async () => {
    vi.stubGlobal('localStorage', {
      getItem() { throw new Error('blocked') },
      setItem() { throw new Error('blocked') }
    })
    const { store, transport, subscribe } = setup()
    const run = vi.spyOn(transport, 'runShellCommand').mockImplementation(async (_, uuid) => uuid)
    expect(await store.runShell('s', '  ')).toBe('')
    expect(subscribe).not.toHaveBeenCalled()
    const uuid = await store.runShell('s', 'pwd', { inline: true })
    expect(run).toHaveBeenCalledExactlyOnceWith('s', uuid, 'pwd')
    expect(store.inlineShells[uuid]?.command).toBe('pwd')
  })

  it('unwraps MCP slash commands and resource mentions from the session agent', async () => {
    const { store } = setup()
    expect((await store.mcpCommands('s')).map(item => item.command)).toEqual(['/mcp__tracker__summarize'])
    expect((await store.mcpResources('s', 'readme')).map(item => item.mention)).toEqual(['@tracker:res://readme'])
    expect(await store.mcpResources('s', 'unknown')).toEqual([])
  })

  it('keeps file suggestions available when optional MCP lookups fail', async () => {
    const { store, transport } = setup()
    const files = vi.spyOn(transport.rpc(AgentService), 'suggestFiles').mockResolvedValue(create(SuggestFilesResponseSchema, { paths: ['file.md'] }))
    const resources = vi.spyOn(transport.rpc(AgentService), 'listMcpResources').mockRejectedValue(new Error('offline'))
    vi.spyOn(transport.rpc(AgentService), 'listMcpCommands').mockRejectedValue(new Error('offline'))
    expect(await store.mcpCommands('s')).toEqual([])
    expect(await store.mcpResources('s', 'fi')).toEqual([])
    expect(await store.suggestFiles('s', 'fi')).toEqual(['file.md'])
    expect(resources).toHaveBeenCalledExactlyOnceWith({ sessionId: 's', query: 'fi', limit: 4 })
    expect(files).toHaveBeenCalledExactlyOnceWith({ sessionId: 's', query: 'fi', limit: 8 })
  })
})
