import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSidecarMonitor } from '~/composables/platform/useSidecarMonitor'

const reload = vi.fn()
const ping = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { location: { reload } })
  vi.stubGlobal('fetch', ping)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('disposes pending checks and ignores late connections after unmount', async () => {
  const scope = effectScope()
  const start = scope.run(() => useSidecarMonitor(() => false))!
  const response = Promise.withResolvers<Response>()
  ping.mockReturnValue(response.promise)
  start('first')
  await vi.advanceTimersByTimeAsync(10000)
  expect(ping).toHaveBeenCalledTimes(1)
  scope.stop()
  expect(ping.mock.calls[0]![1]?.signal?.aborted).toBe(true)
  response.reject(new Error('aborted'))
  start('late')
  await vi.advanceTimersByTimeAsync(5000)
  expect(reload).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('reloads only once for a failed ping followed by a store disconnect', async () => {
  const lost = ref(false)
  const scope = effectScope()
  const start = scope.run(() => useSidecarMonitor(() => lost.value))!
  ping.mockRejectedValue(new Error('gone'))
  start('current')
  await vi.advanceTimersByTimeAsync(5000)
  expect(reload).toHaveBeenCalledOnce()
  lost.value = true
  await nextTick()
  expect(reload).toHaveBeenCalledOnce()
  scope.stop()
})
