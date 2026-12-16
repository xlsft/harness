import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { PermissionMode } from '~/gen/harness/agent/v1/agent_pb'
import { Effort } from '~/gen/harness/llm/v1/content_pb'
import { createSessionState } from '~/lib/session/reducer'
import { useSessionStore } from '~/stores/session.store'
import { sessionInfo } from '~~/test/fixtures/session/events'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  const store = useSessionStore(createPinia())
  const transport = new MockTransport({ tick: 0 })
  store.transport = transport
  store.sessions.parent = createSessionState('parent', { cwd: '/parent' })
  store.order = ['parent']
  const create = vi.spyOn(transport, 'createSession').mockResolvedValue(sessionInfo({ id: 'child', cwd: '/resolved' }))
  vi.spyOn(store, 'subscribe').mockImplementation(() => {})
  return { store, create }
}

it('opens the client snapshot first and retains creation effort without a fork', async () => {
  const { store, create } = setup()
  const worktree = { fromPr: '49' }
  const id = await store.createSession({ cwd: '/repo', worktree, model: 'm', effort: 'high', mode: 'plan' })
  const request = create.mock.calls[0]![0]
  expect(request).toMatchObject({ cwd: '/repo', worktree, model: 'm', effort: Effort.HIGH, permissionMode: PermissionMode.PLAN })
  expect(request).not.toHaveProperty('fork')
  expect(request).not.toHaveProperty('resumeSessionId')
  expect(store.effort[id]).toBe('high')
  expect(store.current?.meta.cwd).toBe('/resolved')
  expect(store.order).toEqual(['child', 'parent'])
  store.$dispose()
})

it('copies a transcript into the chosen destination without requiring a local parent', async () => {
  const { store, create } = setup()
  await store.createSession({ cwd: '/local', forkOf: 'remote' })
  const request = create.mock.calls[0]![0]
  expect(request).toMatchObject({ cwd: '/local', resumeSessionId: 'remote', fork: true })
  expect(request).not.toHaveProperty('forkAtMessageId')
  expect(store.currentId).toBe('child')
  store.$dispose()
})

it('forks before a checkpoint and publishes the local draft before opening a single row', async () => {
  const { store, create } = setup()
  store.order.push('child')
  const open = vi.spyOn(store, 'open').mockImplementation((id) => {
    expect(store.drafts[id]).toBe('edit this')
    expect(store.sessions[id]?.meta.cwd).toBe('/resolved')
    expect(store.order).toEqual(['child', 'parent'])
  })
  await expect(store.fork('parent', { at: 'checkpoint', draft: 'edit this' })).resolves.toBe('child')
  expect(create.mock.calls[0]![0]).toStrictEqual({
    cwd: '/parent', resumeSessionId: 'parent', fork: true, forkAtMessageId: 'checkpoint'
  })
  expect(open).toHaveBeenCalledExactlyOnceWith('child')
  store.$dispose()
})

it('does not publish a rejected fork or send an empty checkpoint', async () => {
  const { store, create } = setup()
  create.mockRejectedValueOnce(new Error('refused'))
  await expect(store.fork('parent', { at: '', draft: 'edit this' })).rejects.toThrow('refused')
  expect(create.mock.calls[0]![0]).not.toHaveProperty('forkAtMessageId')
  expect(store.order).toEqual(['parent'])
  expect(store.drafts).toEqual({})
  expect(store.sessions.child).toBeUndefined()
  store.$dispose()
})

it.each(['replace', 'reconnect', 'dispose'])('does not return an obsolete session ID after client %s', async (action) => {
  const { store, create } = setup()
  const pending = Promise.withResolvers<ReturnType<typeof sessionInfo>>()
  create.mockReturnValueOnce(pending.promise)
  const opening = action === 'replace'
    ? store.createSession({ cwd: '/project', effort: 'high' })
    : store.fork('parent', { draft: 'edit this' })
  if (action === 'dispose') store.$dispose()
  else {
    const previous = store.transport
    store.transport = null
    store.transport = action === 'replace' ? new MockTransport({ tick: 0 }) : previous
  }
  pending.resolve(sessionInfo({ id: 'obsolete' }))
  await expect(opening).rejects.toThrow('not connected')
  expect(store.order).toEqual(['parent'])
  expect(store.sessions.obsolete).toBeUndefined()
  expect(store.effort.obsolete).toBeUndefined()
  expect(store.drafts.obsolete).toBeUndefined()
  expect(store.subscribe).not.toHaveBeenCalled()
  if (action !== 'dispose') store.$dispose()
})
