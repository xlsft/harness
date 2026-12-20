// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, assert, beforeEach, expect, it, vi } from 'vitest'
import { useDesktopStartup } from '~/composables/platform/useDesktopStartup'
import { startAppUpdateChecks } from '~/composables/platform/useAppUpdate'
import { agentEndpoint, authStatus, guardQuit, isDesktop, updateCheck, type AuthStatus, type Endpoint } from '~~/modules/platform/desktop'

vi.mock('~~/modules/platform/desktop', () => ({
  isDesktop: vi.fn(),
  agentEndpoint: vi.fn(),
  authStatus: vi.fn(),
  guardQuit: vi.fn(),
  updateCheck: vi.fn()
}))
vi.mock('~/stores/preferences.store', () => ({ usePreferencesStore: () => ({ read: async () => ({}) }) }))

const sessions = { ready: true, error: '', account: {}, connectionLost: false, connect: vi.fn() }
const stop = vi.fn()
const startDeepLinks = vi.fn()
const monitor = vi.fn<typeof fetch>()

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(isDesktop).mockReturnValue(true)
  vi.mocked(guardQuit).mockResolvedValue(stop)
  vi.mocked(authStatus).mockResolvedValue({ signed_in: true, name: 'Sam', server: 'https://example.org' })
  vi.mocked(agentEndpoint).mockResolvedValue({ url: 'http://localhost:8080', token: 'local' })
  vi.mocked(updateCheck).mockResolvedValue({ state: 'up_to_date', current: '1.0.0' })
  sessions.ready = true
  sessions.error = ''
  sessions.account = {}
  vi.stubGlobal('useSessionStore', () => sessions)
  vi.stubGlobal('useRunningWork', () => ({ runningWork: (message: string) => message }))
  vi.stubGlobal('useState', (_: string, initialize: () => unknown) => ref(initialize()))
  vi.stubGlobal('startAppUpdateChecks', startAppUpdateChecks)
  vi.stubGlobal('startDeepLinks', startDeepLinks)
  vi.stubGlobal('fetch', monitor)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function mountRoot() {
  let startup: ReturnType<typeof useDesktopStartup>
  const wrapper = mount({
    setup() {
      startup = useDesktopStartup()
      return () => null
    }
  })
  return { wrapper, startup }
}

it('does not register native services in a web or IDE window', async () => {
  vi.mocked(isDesktop).mockReturnValue(false)
  const { startup } = mountRoot()
  await flushPromises()
  expect(startup).toBeUndefined()
  expect(guardQuit).not.toHaveBeenCalled()
  expect(authStatus).not.toHaveBeenCalled()
  expect(updateCheck).not.toHaveBeenCalled()
})

it('waits for sign-in and connection before starting links and sidecar monitoring', async () => {
  vi.mocked(authStatus).mockResolvedValueOnce({ signed_in: false })
  const pending = Promise.withResolvers<undefined>()
  sessions.connect.mockReturnValueOnce(pending.promise)
  const { wrapper, startup } = mountRoot()
  await flushPromises()
  assert.isDefined(startup)
  expect(startup.state.value.phase).toBe('signin')
  expect(agentEndpoint).not.toHaveBeenCalled()
  const connection = startup.connect()
  await startup.connect()
  await flushPromises()
  expect(startup.state.value.phase).toBe('checking')
  expect(sessions.account).toEqual({ name: 'Sam', server: 'https://example.org', role: '' })
  expect(sessions.connect).toHaveBeenCalledExactlyOnceWith('http://localhost:8080', 'local')
  expect(startDeepLinks).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(5000)
  expect(monitor).not.toHaveBeenCalled()
  pending.resolve(undefined)
  await connection
  expect(startup.state.value.phase).toBe('ready')
  expect(startDeepLinks).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(5000)
  expect(monitor).toHaveBeenCalledExactlyOnceWith('http://localhost:8080', expect.objectContaining({ cache: 'no-store' }))
  wrapper.unmount()
  expect(stop).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('reports sidecar failure and retries through the shell', async () => {
  vi.mocked(agentEndpoint).mockRejectedValueOnce(new Error('Sidecar unavailable'))
  const { startup } = mountRoot()
  await flushPromises()
  assert.isDefined(startup)
  expect(startup.state.value).toEqual({ phase: 'signin', error: 'Sidecar unavailable' })
  expect(startDeepLinks).not.toHaveBeenCalled()
  await startup.connect()
  expect(startup.state.value.phase).toBe('ready')
})

it('unsubscribes a late quit guard and discards a delayed sign-in after unmount', async () => {
  const guard = Promise.withResolvers<() => void>()
  const status = Promise.withResolvers<AuthStatus>()
  vi.mocked(guardQuit).mockReturnValueOnce(guard.promise)
  vi.mocked(authStatus).mockReturnValueOnce(status.promise)
  const { wrapper } = mountRoot()
  wrapper.unmount()
  guard.resolve(stop)
  status.resolve({ signed_in: true })
  await flushPromises()
  expect(stop).toHaveBeenCalledOnce()
  expect(sessions.account).toEqual({})
  expect(agentEndpoint).not.toHaveBeenCalled()
})

it('ignores an endpoint that arrives after the app closes', async () => {
  const endpoint = Promise.withResolvers<Endpoint>()
  vi.mocked(agentEndpoint).mockReturnValueOnce(endpoint.promise)
  const { wrapper } = mountRoot()
  await flushPromises()
  wrapper.unmount()
  endpoint.resolve({ url: 'http://localhost:8080', token: 'local' })
  await flushPromises()
  expect(sessions.connect).not.toHaveBeenCalled()
  expect(startDeepLinks).not.toHaveBeenCalled()
})

it('releases the update interval and never starts links for a closed window', async () => {
  const pending = Promise.withResolvers<undefined>()
  sessions.connect.mockReturnValueOnce(pending.promise)
  const { wrapper } = mountRoot()
  await flushPromises()
  expect(updateCheck).toHaveBeenCalledOnce()
  wrapper.unmount()
  pending.resolve(undefined)
  await flushPromises()
  expect(startDeepLinks).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
  mountRoot()
  await flushPromises()
  expect(updateCheck).toHaveBeenCalledTimes(2)
})

it('waits for a ready store before taking queued links and monitoring the client', async () => {
  sessions.ready = false
  sessions.error = 'Not connected'
  const { startup, wrapper } = mountRoot()
  await flushPromises()
  expect(startup?.state.value).toEqual({ phase: 'signin', error: 'Not connected' })
  expect(startDeepLinks).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(5000)
  expect(monitor).not.toHaveBeenCalled()
  sessions.ready = true
  const unsubscribe = vi.fn()
  startDeepLinks.mockReturnValueOnce(unsubscribe)
  await startup?.connect()
  expect(startup?.state.value).toEqual({ phase: 'ready' })
  wrapper.unmount()
  expect(unsubscribe).toHaveBeenCalledOnce()
})

it('does not start the sidecar or open queued links for an incompatible desktop', async () => {
  const incompatible = { current: '1.0.0', minimum: '1.1.0', serverVersion: '1.2.0', saved: true }
  vi.mocked(authStatus).mockResolvedValueOnce({ signed_in: false, incompatible })
  const { startup } = mountRoot()
  await flushPromises()
  expect(startup?.state.value).toEqual({ phase: 'signin', incompatible })
  expect(agentEndpoint).not.toHaveBeenCalled()
  expect(startDeepLinks).not.toHaveBeenCalled()
})
