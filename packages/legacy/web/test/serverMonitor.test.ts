import { createConnectTransport } from '@connectrpc/connect-web'
import { DeviceAuthService } from '~/gen/harness/auth/v1/auth_pb'
import { Code, ConnectError, createClient } from '@connectrpc/connect'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createServerMonitor } from '~~/modules/rpc/runtime/server.monitor'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('retries until the server responds and cancels checks on disconnect', async () => {
  const probe = vi.fn()
    .mockRejectedValueOnce(new ConnectError('offline', Code.Unavailable))
    .mockRejectedValueOnce(new ConnectError('timeout', Code.DeadlineExceeded))
    .mockResolvedValue({})
  const report = vi.fn()
  const stop = createServerMonitor().start(probe, report)
  await vi.advanceTimersByTimeAsync(0)
  expect(report).toHaveBeenLastCalledWith(true)
  await vi.advanceTimersByTimeAsync(2500)
  expect(report).toHaveBeenLastCalledWith(true)
  await vi.advanceTimersByTimeAsync(2500)
  expect(report).toHaveBeenLastCalledWith(false)
  stop()
  expect(vi.getTimerCount()).toBe(0)
})

it('does not lock a signed-out client or publish stale probe responses', async () => {
  const late = Promise.withResolvers<unknown>()
  const report = vi.fn()
  const probe = vi.fn().mockRejectedValueOnce(new ConnectError('sign in', Code.Unauthenticated)).mockReturnValue(late.promise)
  const stop = createServerMonitor().start(probe, report)
  await vi.advanceTimersByTimeAsync(15000)
  expect(report).not.toHaveBeenCalledWith(true)
  stop()
  expect(probe.mock.calls[1]![0].signal.aborted).toBe(true)
  report.mockClear()
  late.reject(new ConnectError('offline', Code.Unavailable))
  await vi.advanceTimersByTimeAsync(5000)
  expect(report).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('blocks immediately on a proxy outage and ignores a healthy response started before it', async () => {
  const monitor = createServerMonitor()
  const service = createClient(DeviceAuthService, createConnectTransport({
    baseUrl: 'https://client.example.test',
    interceptors: [monitor.intercept],
    fetch: async () => Response.json({ code: 'unavailable', message: 'harness server is unreachable' }, { status: 502 })
  }))
  const late = Promise.withResolvers<unknown>()
  const probe = vi.fn().mockReturnValueOnce(late.promise).mockResolvedValue({})
  const report = vi.fn()
  const stop = monitor.start(probe, report)
  await expect(service.getMe({})).rejects.toThrow('harness server is unreachable')
  expect(report).toHaveBeenLastCalledWith(true)
  late.resolve({})
  await vi.advanceTimersByTimeAsync(1)
  expect(report).toHaveBeenLastCalledWith(true)
  await vi.advanceTimersByTimeAsync(2500)
  expect(report).toHaveBeenLastCalledWith(false)
  stop()
})
