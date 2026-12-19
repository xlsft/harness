// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { UserConnectionSchema, GetGitHubAppManifestRequestSchema, GetUserAuthStatusResponse_State as State } from '~/gen/harness/vcs/v1/vcs_pb'
import { effectScope, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useCodeHostAuthorization, useTrackerAuthorization } from '~/composables/settings/useConnectionAuthorization'
import { TrackerConnectionScope } from '~/lib/issues/types'

const trackers = reactive({
  connection: 1, startOAuth: vi.fn(), startKnowledgeOAuth: vi.fn(), getLocalTrackerOAuth: vi.fn(), testKnowledgeConnection: vi.fn()
})
const vcs = { startUserAuth: vi.fn(), getUserAuthStatus: vi.fn(), getGitHubAppManifest: vi.fn() }
const browser = vi.hoisted(() => vi.fn())
vi.mock('~~/modules/platform/desktop', () => ({ openExternal: browser }))
vi.mock('~/stores/trackers.store', () => ({ useTrackersStore: () => trackers }))
vi.mock('~/stores/vcs.store', () => ({ useVcsStore: () => vcs }))
vi.mock('~/stores/connection.store', () => ({
  useConnectionStore: () => ({
    get version() {
      return trackers.connection
    }
  })
}))

const row = { scope: TrackerConnectionScope.DEVICE, id: 'one' }
const refresh = vi.fn(async () => {})
const error = ref('')
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  scope = effectScope()
  vi.useFakeTimers()
  error.value = ''
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it('opens company knowledge authorization without device polling and tests the saved source by ID', async () => {
  const source = { ...row, scope: TrackerConnectionScope.ADMIN }
  trackers.startKnowledgeOAuth.mockResolvedValue({ url: 'https://wiki.test', flowId: '' })
  trackers.testKnowledgeConnection.mockResolvedValue({ ok: true, login: 'user' })
  const auth = scope.run(() => useTrackerAuthorization('knowledge', refresh))!
  await auth.authorize(source)
  expect(trackers.startKnowledgeOAuth).toHaveBeenCalledWith(source.scope, source.id)
  expect(browser).toHaveBeenCalledWith('https://wiki.test')
  expect(trackers.getLocalTrackerOAuth).not.toHaveBeenCalled()
  expect(auth.notes.value.one).toContain('click Test')
  await auth.test(source)
  expect(trackers.testKnowledgeConnection).toHaveBeenCalledWith(source.scope, { id: source.id })
  expect(auth.notes.value.one).toContain('user')
  expect(refresh).toHaveBeenCalledOnce()
})

it('catches failures on later polls and keeps concurrent row feedback separate', async () => {
  trackers.startOAuth.mockImplementation((_, id) => ({ url: 'https://tracker.test', flowId: id }))
  trackers.getLocalTrackerOAuth.mockResolvedValueOnce({ done: false }).mockResolvedValueOnce({ done: true }).mockRejectedValue(new Error('[internal] Offline'))
  const auth = scope.run(() => useTrackerAuthorization('tracker', refresh))!
  const first = auth.authorize(row)
  await auth.authorize({ ...row, id: 'two' })
  await vi.advanceTimersByTimeAsync(1500)
  await first
  expect(auth.notes.value).toEqual({ one: 'Offline', two: 'Authorized' })
  expect(refresh).toHaveBeenCalledOnce()
})

it('stops every pending row on disposal', async () => {
  trackers.startOAuth.mockResolvedValue({ url: 'https://tracker.test', flowId: 'device' })
  trackers.getLocalTrackerOAuth.mockResolvedValue({ done: false })
  const auth = scope.run(() => useTrackerAuthorization('tracker', refresh))!
  const flows = [auth.authorize(row), auth.authorize({ ...row, id: 'two' })]
  await vi.advanceTimersByTimeAsync(0)
  expect(vi.getTimerCount()).toBe(2)
  scope.stop()
  expect(vi.getTimerCount()).toBe(0)
  await Promise.all(flows)
  expect(refresh).not.toHaveBeenCalled()
})

it('discards a late authorization URL after switching connections', async () => {
  const start = Promise.withResolvers<{ url: string, flowId: string }>()
  trackers.startOAuth.mockReturnValue(start.promise)
  const auth = scope.run(() => useTrackerAuthorization('tracker', refresh))!
  const pending = auth.authorize(row)
  trackers.connection++
  start.resolve({ url: 'https://old.test', flowId: 'old' })
  await pending
  expect(browser).not.toHaveBeenCalled()
  expect(auth.notes.value).toEqual({})
})

it('keeps a code host busy until the account connects and stops polling on timeout', async () => {
  vcs.startUserAuth.mockResolvedValue({ authorizationUrl: 'https://host.test', flowId: 'host' })
  vcs.getUserAuthStatus.mockResolvedValue({ state: State.PENDING })
  const auth = scope.run(() => useCodeHostAuthorization(refresh, error))!
  const pending = auth.connect(create(UserConnectionSchema, { connectionId: row.id }))
  expect(auth.busy(row.id)).toBe(true)
  await vi.advanceTimersByTimeAsync(300000)
  await pending
  expect(auth.busy(row.id)).toBe(false)
  expect(error.value).toContain('five minutes')
  expect(refresh).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('posts the manifest to a new tab and removes the temporary form even when submission fails', async () => {
  vcs.getGitHubAppManifest.mockResolvedValue({ postUrl: 'https://host.test/register', manifestJson: '{"name":"integration"}' })
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.isConnected).toBe(true)
    expect(this.method.toLowerCase()).toBe('post')
    expect(this.action).toBe('https://host.test/register')
    expect(this.target).toBe('_blank')
    expect(new FormData(this).get('manifest')).toBe('{"name":"integration"}')
    throw new Error('Blocked')
  })
  const auth = scope.run(() => useCodeHostAuthorization(refresh, error))!
  expect(await auth.registerGitHubApp(create(GetGitHubAppManifestRequestSchema, { appName: ' app ', baseUrl: ' https://host.test ', organization: '' }))).toBe(false)
  expect(submit).toHaveBeenCalledOnce()
  expect(error.value).toBe('Blocked')
  expect(document.querySelector('form')).toBeNull()
})

it('does not replace a newer authorization result with an earlier test failure', async () => {
  const pending = Promise.withResolvers<never>()
  const other = Promise.withResolvers<{ ok: boolean, login: string }>()
  trackers.testKnowledgeConnection.mockReturnValueOnce(pending.promise).mockReturnValueOnce(other.promise)
  trackers.startKnowledgeOAuth.mockResolvedValue({ url: 'https://wiki.test', flowId: 'device' })
  trackers.getLocalTrackerOAuth.mockResolvedValue({ done: true })
  const auth = scope.run(() => useTrackerAuthorization('knowledge', refresh))!
  const test = auth.test(row)
  const independent = auth.test({ ...row, id: 'two' })
  await auth.authorize(row)
  pending.reject(new Error('Old credentials'))
  other.resolve({ ok: true, login: 'alice' })
  await Promise.all([test, independent])
  expect(auth.notes.value.one).toBe('Authorized')
  expect(auth.notes.value.two).toContain('alice')
})

it('clears the timeout notice when the user signs in again', async () => {
  error.value = 'Expired'
  vcs.startUserAuth.mockResolvedValue({ authorizationUrl: 'https://host.test', flowId: 'new' })
  vcs.getUserAuthStatus.mockResolvedValue({ state: State.CONNECTED })
  const auth = scope.run(() => useCodeHostAuthorization(refresh, error))!
  await auth.connect(create(UserConnectionSchema, { connectionId: row.id }))
  expect(error.value).toBe('')
  expect(refresh).toHaveBeenCalledOnce()
})
