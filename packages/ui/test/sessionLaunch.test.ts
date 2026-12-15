import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSessionLaunch } from '~/composables/session/useSessionLaunch'

const session = { send: vi.fn(), refreshList: vi.fn(), drafts: {} as Record<string, string> }
const hosts = { start: vi.fn(), get: vi.fn(), cancel: vi.fn() }
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => session }))
vi.mock('~/stores/hosts.store', () => ({ useHostsStore: () => hosts }))
const replace = vi.fn()
const add = vi.fn()
const query = { new: '1', cwd: '/app', fork: 'old', draft: 'draft', issue: 'card', panes: 'files' }
const request = {
  hostId: 'machine', repositoryKey: 'https://github.com/Team/App.git', baseRef: '', model: '',
  prompt: 'hello', landing: 'branch' as const, freshClone: false
}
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
  const text = ref('hello')
  const launch = scope.run(() => useSessionLaunch(text))!
  return { text, launch }
}

it('opens a local session before sending and hands rejected text to its composer', async () => {
  const { launch } = setup()
  session.send.mockRejectedValueOnce(new Error('offline'))
  await launch.sendFirst('new', 'hello', [])
  expect(replace).toHaveBeenCalledWith({ query: { session: 'new', panes: 'files' } })
  expect(replace).toHaveBeenCalledBefore(session.send)
  expect(session.refreshList).not.toHaveBeenCalled()
  expect(session.drafts).toEqual({ new: 'hello' })
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ description: 'offline' }))
})

it('opens a remote machine session even if the list refresh failed', async () => {
  const { launch } = setup()
  session.refreshList.mockRejectedValueOnce(new Error('offline'))
  await launch.openRemote('remote')
  expect(session.refreshList).toHaveBeenCalledBefore(replace)
  expect(replace).toHaveBeenCalledWith({ query: { session: 'remote', issue: 'card', panes: 'files' } })
})

it('follows queued host work and keeps the issue parameter after refreshing the session list', async () => {
  vi.useFakeTimers()
  const { launch, text } = setup()
  hosts.start.mockResolvedValueOnce({ id: 'work', state: 'queued' })
  hosts.get.mockResolvedValueOnce({ id: 'work', state: 'running', sessionId: 'hosted' })
  const start = launch.submit(() => launch.startHosted(request), () => false)
  await vi.advanceTimersByTimeAsync(0)
  expect(text.value).toBe('')
  expect(launch.busy.value).toBe(true)
  expect(launch.waiting.value).toBe('work')
  await vi.advanceTimersByTimeAsync(1000)
  await start
  expect(hosts.start).toHaveBeenCalledWith({ ...request, repositoryKey: 'github.com/team/app', idempotencyKey: expect.any(String) })
  expect(hosts.get).toHaveBeenCalledWith('work')
  expect(session.refreshList).toHaveBeenCalledBefore(replace)
  expect(replace).toHaveBeenCalledWith({ query: { session: 'hosted', issue: 'card', panes: 'files' } })
  expect(launch.busy.value).toBe(false)
})

it('reports a hosted refresh failure on the creation form and prevents double submission', async () => {
  const { launch } = setup()
  hosts.start.mockResolvedValueOnce({ id: 'work', state: 'running', sessionId: 'hosted' })
  session.refreshList.mockRejectedValueOnce(new Error('offline'))
  const submit = () => launch.submit(() => launch.startHosted(request), () => false)
  await Promise.all([submit(), submit()])
  expect(hosts.start).toHaveBeenCalledTimes(1)
  expect(replace).not.toHaveBeenCalled()
  expect(launch.error.value).toBe('offline')
  expect(launch.busy.value).toBe(false)
})
