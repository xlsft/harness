import { effectScope, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useConnectorSignIn } from '~/composables/extensions/useConnectorSignIn'
import { GetOAuthFlowResponse_State as Flow } from '~/lib/mcp/types'

const browser = vi.hoisted(() => vi.fn())
const store = { startOAuth: vi.fn(), getOAuthFlow: vi.fn() }
const connection = reactive({ version: 1 })
vi.mock('~~/modules/platform/desktop', () => ({ openExternal: browser }))
vi.mock('~/stores/extensions.store', () => ({ useExtensionsStore: () => store }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))

const flow = { authorizationUrl: 'https://example.test/login', flowId: 'flow' }
const changed = vi.fn()
const failed = vi.fn()
let scope: ReturnType<typeof effectScope>
const server = ref('first')

beforeEach(() => {
  vi.useFakeTimers()
  scope = effectScope()
  server.value = 'first'
  store.startOAuth.mockResolvedValue(flow)
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
  vi.resetAllMocks()
})

function setup() {
  return scope.run(() => useConnectorSignIn(() => server.value, changed, failed))!
}

it('does not open a browser for a closed detail sheet', async () => {
  const attempt = setup().signIn()
  scope.stop()
  await attempt
  expect(browser).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('cancels a scheduled poll on connection replacement', async () => {
  const auth = setup()
  const attempt = auth.signIn()
  await vi.advanceTimersByTimeAsync(0)
  expect(auth.signingIn.value).toBe(true)
  expect(vi.getTimerCount()).toBe(1)
  connection.version++
  await attempt
  expect(vi.getTimerCount()).toBe(0)
  expect(auth.signingIn.value).toBe(false)
  expect(store.getOAuthFlow).not.toHaveBeenCalled()
})

it('ignores the previous connector while a new sign-in completes', async () => {
  const pending = Promise.withResolvers<{ state: Flow }>()
  store.getOAuthFlow.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ state: Flow.PENDING }).mockResolvedValueOnce({ state: Flow.COMPLETED })
  const auth = setup()
  const first = auth.signIn()
  await vi.advanceTimersByTimeAsync(2000)
  server.value = 'second'
  const second = auth.signIn()
  pending.resolve({ state: Flow.COMPLETED })
  await first
  expect(changed).not.toHaveBeenCalled()
  expect(auth.signingIn.value).toBe(true)
  await vi.advanceTimersByTimeAsync(4000)
  await second
  expect(store.startOAuth).toHaveBeenLastCalledWith({ serverId: 'second' })
  expect(changed).toHaveBeenCalledTimes(1)
  expect(failed).not.toHaveBeenCalled()
})
