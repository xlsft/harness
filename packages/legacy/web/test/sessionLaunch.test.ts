import { effectScope, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSessionHost } from '~/composables/session/useSessionHost'
import { CLOUD_HOST } from '~/lib/hosts/types'
import { useSessionLaunch } from '~/composables/session/useSessionLaunch'

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
const session = { createSession: vi.fn(), send: vi.fn(), refreshList: vi.fn(), drafts: {} as Record<string, string> }
const hosts = { list: vi.fn(), start: vi.fn(), get: vi.fn(), cancel: vi.fn() }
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
  replace.mockImplementationOnce(() => scope.stop())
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
  expect(replace).toHaveBeenCalledWith({ query: { session: 'remote', panes: 'files' } })
})

it('acknowledges a queued host session and clears the consumed issue query', async () => {
  vi.useFakeTimers()
  const { launch, text } = setup()
  hosts.start.mockResolvedValueOnce({ id: 'work', state: 'queued' })
  hosts.get.mockResolvedValueOnce({ id: 'work', state: 'running', sessionId: 'hosted' })
  const accepted = vi.fn()
  const start = launch.submit(() => launch.startHosted(request, [], accepted))
  await vi.advanceTimersByTimeAsync(0)
  expect(text.value).toBe('')
  expect(launch.busy.value).toBe(true)
  expect(launch.waitingWork.value?.id).toBe('work')
  await vi.advanceTimersByTimeAsync(1000)
  await start
  expect(hosts.start).toHaveBeenCalledWith({ ...request, repositoryKey: 'github.com/team/app', idempotencyKey: expect.any(String) })
  expect(accepted).toHaveBeenCalledExactlyOnceWith('hosted')
  expect(hosts.get).toHaveBeenCalledWith('work')
  expect(session.refreshList).toHaveBeenCalledBefore(replace)
  expect(replace).toHaveBeenCalledWith({ query: { session: 'hosted', panes: 'files' } })
  expect(launch.busy.value).toBe(false)
})

it('reports a hosted refresh failure on the creation form and prevents double submission', async () => {
  const { launch } = setup()
  hosts.start.mockResolvedValueOnce({ id: 'work', state: 'running', sessionId: 'hosted' })
  session.refreshList.mockRejectedValueOnce(new Error('offline'))
  const submit = () => launch.submit(() => launch.startHosted(request))
  await Promise.all([submit(), submit()])
  expect(hosts.start).toHaveBeenCalledTimes(1)
  expect(replace).not.toHaveBeenCalled()
  expect(launch.error.value).toBe('offline')
  expect(launch.busy.value).toBe(false)
})

it('cancels scheduled checks on leaving the form without cancelling host work', async () => {
  vi.useFakeTimers()
  const { launch } = setup()
  hosts.start.mockResolvedValueOnce({ id: 'work', state: 'queued' })
  const pending = launch.submit(() => launch.startHosted(request))
  await vi.advanceTimersByTimeAsync(0)
  scope.stop()
  expect(vi.getTimerCount()).toBe(0)
  await pending
  expect(hosts.get).not.toHaveBeenCalled()
  expect(hosts.cancel).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalled()
})

it('keeps the next attempt locked and visible after a cancelled host poll returns', async () => {
  vi.useFakeTimers()
  const { launch } = setup()
  const stale = Promise.withResolvers<{ id: string, sessionId: string }>()
  hosts.start.mockResolvedValueOnce({ id: 'first', state: 'queued' }).mockResolvedValueOnce({ id: 'second', state: 'queued' })
  hosts.get.mockReturnValueOnce(stale.promise)
  const submit = () => launch.submit(() => launch.startHosted(request))
  const first = submit()
  await vi.advanceTimersByTimeAsync(1000)
  await launch.cancelWaiting()
  expect(hosts.cancel).toHaveBeenCalledWith('first')
  const second = submit()
  await vi.advanceTimersByTimeAsync(0)
  stale.resolve({ id: 'first', sessionId: 'late' })
  await first
  expect(launch.busy.value).toBe(true)
  expect(launch.waitingWork.value?.id).toBe('second')
  expect(replace).not.toHaveBeenCalled()
  await launch.cancelWaiting()
  await second
})

it('does not navigate on a previous client after its list refresh resolves', async () => {
  const { launch } = setup()
  const list = Promise.withResolvers<undefined>()
  session.refreshList.mockReturnValueOnce(list.promise)
  const pending = launch.openRemote('previous')
  connection.version++
  list.resolve(undefined)
  await pending
  expect(replace).not.toHaveBeenCalled()
})

it('keeps the checkout draft when switching hosts and uses a branch for cloud-only work', async () => {
  const { launch } = setup()
  const { hosts: choices, host, draft, landingOptions, hostName, load } = useSessionHost()
  hosts.list.mockResolvedValueOnce([{ id: 'machine', name: 'Office' }])
  await load()
  host.value = 'machine'
  expect(hostName.value).toBe('Office')
  expect(landingOptions.value.map(option => option.value)).toEqual(['pull_request', 'branch', 'none'])
  draft.value.repositoryKey = request.repositoryKey
  draft.value.baseRef = '  main '
  draft.value.landing = 'none'
  draft.value.freshClone = true
  host.value = CLOUD_HOST
  expect(draft.value.freshClone).toBe(false)
  expect(landingOptions.value.map(option => option.value)).toEqual(['pull_request', 'branch'])
  hosts.start.mockResolvedValueOnce({ id: 'job', sessionId: 'running' })
  await launch.startHosted({ ...draft.value, model: '', prompt: 'hello' })
  expect(hosts.start).toHaveBeenCalledWith({
    ...request, hostId: CLOUD_HOST, baseRef: 'main', repositoryKey: 'github.com/team/app', idempotencyKey: expect.any(String)
  })
  expect(draft.value.baseRef).toBe('  main ')
  hosts.list.mockRejectedValueOnce(new Error('Unavailable'))
  await load()
  expect(choices.value).toEqual([])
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

it('keeps text typed after dispatch when the host accepts the original prompt', async () => {
  const { launch, text } = setup()
  const accepted = Promise.withResolvers<{ id: string, sessionId: string }>()
  hosts.start.mockReturnValueOnce(accepted.promise)
  const pending = launch.startHosted(request)
  text.value = 'Later edit'
  accepted.resolve({ id: 'work', sessionId: 'new' })
  await pending
  expect(text.value).toBe('Later edit')
})

it.each(['hello', ''])('delivers files with the original hosted prompt once, including an empty prompt "%s"', async (prompt) => {
  const { launch } = setup()
  const accepted = vi.fn()
  const files = [{ file: new File(['hello'], 'note.txt') }]
  hosts.start.mockResolvedValueOnce({ id: 'work', state: 'running', sessionId: 'hosted' })
  const submit = () => launch.submit(() => launch.startHosted({ ...request, prompt }, files, accepted))
  session.send.mockRejectedValueOnce(new Error('offline'))
  await submit()
  expect(hosts.start).toHaveBeenCalledWith(expect.objectContaining({ prompt: '' }))
  expect(accepted).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalled()
  await submit()
  expect(hosts.start).toHaveBeenCalledOnce()
  expect(session.send).toHaveBeenCalledWith('hosted', prompt, [expect.objectContaining({
    name: 'note.txt', data: new TextEncoder().encode('hello')
  })], expect.any(String))
  expect(session.send.mock.calls[0]).toEqual(session.send.mock.calls[1])
  expect(accepted).toHaveBeenCalledOnce()
  expect(replace).toHaveBeenCalledOnce()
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

it('resumes polling the same host job after a temporary read failure', async () => {
  vi.useFakeTimers()
  const { launch } = setup()
  hosts.start.mockResolvedValueOnce({ id: 'queued', state: 'queued' })
  hosts.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ sessionId: 'ready' })
  const submit = () => launch.submit(() => launch.startHosted(request))
  const first = submit()
  await vi.advanceTimersByTimeAsync(1000)
  await first
  const retry = submit()
  await vi.advanceTimersByTimeAsync(1000)
  await retry
  expect(hosts.start).toHaveBeenCalledOnce()
  expect(hosts.get).toHaveBeenCalledTimes(2)
  expect(replace).toHaveBeenCalledOnce()
})
