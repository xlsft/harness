import { effectScope, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSessionLaunch } from '~/composables/session/useSessionLaunch'

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
const session = { createSession: vi.fn(), send: vi.fn(), refreshList: vi.fn(), drafts: {} as Record<string, string> }
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => session }))
const replace = vi.fn()
const add = vi.fn()
const query = { new: '1', cwd: '/app', fork: 'old', draft: 'draft', issue: 'card', panes: 'files' }
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  scope = effectScope()
  session.drafts = {}
  vi.stubGlobal('useRoute', () => ({ query }))
  vi.stubGlobal('useRouter', () => ({ replace }))
  vi.stubGlobal('useToast', () => ({ add }))
})
afterEach(() => {
  scope.stop()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup() {
  const launch = scope.run(() => useSessionLaunch())!
  return { launch }
}

it('opens a local session before sending and hands rejected text to its composer', async () => {
  const { launch } = setup()
  replace.mockImplementationOnce(() => scope.stop())
  session.send.mockRejectedValueOnce(new Error('offline'))
  await launch.sendFirst('new', 'hello', [])
  expect(replace).toHaveBeenCalledWith({ query: { session: 'new', panes: 'files' } })
  expect(replace).toHaveBeenCalledBefore(session.send)
  expect(session.refreshList).not.toHaveBeenCalled()
  expect(session.drafts).toEqual({ new: 'hello' })
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ description: 'offline' }))
})

it('does not deliver a local prompt through the replacement connection after navigation', async () => {
  const { launch } = setup()
  const route = Promise.withResolvers<undefined>()
  replace.mockReturnValueOnce(route.promise)
  const sending = launch.sendFirst('same-id', 'private prompt', [])
  connection.version++
  route.resolve(undefined)
  await sending
  expect(session.send).not.toHaveBeenCalled()
  expect(session.drafts).toEqual({})
})

it('keeps a replacement draft when an old first send fails', async () => {
  const { launch } = setup()
  const request = Promise.withResolvers<never>()
  session.send.mockReturnValueOnce(request.promise)
  const sending = launch.sendFirst('same-id', 'private prompt', [])
  await vi.waitFor(() => expect(session.send).toHaveBeenCalledOnce())
  connection.version++
  session.drafts['same-id'] = 'new server'
  request.reject(new Error('Disconnected'))
  await sending
  expect(session.drafts).toEqual({ 'same-id': 'new server' })
  expect(add).not.toHaveBeenCalled()
})

it('reopens a created local session without creating another one after a navigation failure', async () => {
  const { launch } = setup()
  replace.mockRejectedValueOnce(new Error('navigation'))
  const start = vi.fn(() => launch.startLocal({ cwd: '/repo' }, 'hello', [], vi.fn()))
  session.createSession.mockResolvedValueOnce('created')
  await launch.submit(start)
  expect(launch.worktreeFailed.value).toBe(false)
  await launch.submit(start)
  expect(start).toHaveBeenCalledOnce()
  expect(session.send).toHaveBeenCalledExactlyOnceWith('created', 'hello', [])
})
