import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BrowserConnection } from '~/lib/browser/connection'
import { stateView } from '~/lib/browser/types'
import type { AgentSocketHandlers } from '~~/modules/rpc/runtime/socket'
import { TerminalConnection } from '~/lib/terminal/connection'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it.each(['browser', 'terminal'])('ignores a late %s ticket failure after close', async (service) => {
  const request = Promise.withResolvers<never>()
  const issue = vi.fn(() => request.promise)
  const connection = service === 'browser'
    ? new BrowserConnection({ open: issue, socket: vi.fn() }, 's')
    : new TerminalConnection({ attach: issue, open: vi.fn() }, 'term')
  const ready = connection.connect()
  connection.close()
  request.reject(new Error('offline'))
  await expect(ready).rejects.toThrow('connection closed')
  await vi.advanceTimersByTimeAsync(5000)
  expect(connection.state).toBe('closed')
  expect(connection.error).toBeUndefined()
  expect(issue).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['browser', 'terminal'])('settles a rejected %s socket constructor without exposing the ticket', async (service) => {
  const issue = vi.fn(async () => ({ ticket: 'secret', state: stateView(undefined) }))
  const open = vi.fn(() => {
    throw new Error('invalid protocol ticket.secret')
  })
  const connection = service === 'browser'
    ? new BrowserConnection({ open: issue, socket: open }, 's')
    : new TerminalConnection({ attach: issue, open }, 'term')
  await expect(connection.connect()).rejects.toThrow(`Unable to open ${service} socket`)
  expect(String(connection.error)).not.toContain('secret')
  expect(connection.state).toBe('closed')
  expect(vi.getTimerCount()).toBe(0)
})

it('drops the initial browser snapshot if its ticket arrives after close', async () => {
  const socket = vi.fn()
  const onState = vi.fn()
  const connection = new BrowserConnection({ open: async () => ({ ticket: 'late', state: stateView(undefined) }), socket }, 's')
  connection.onState(onState)
  const ready = connection.connect()
  connection.close()
  await expect(ready).rejects.toThrow('connection closed')
  expect(onState).not.toHaveBeenCalled()
  expect(socket).not.toHaveBeenCalled()
})

it('does not open a terminal socket if a connection listener closes it during startup', async () => {
  const open = vi.fn()
  const connection = new TerminalConnection({ attach: vi.fn(), open }, 'term', 'initial')
  connection.onStateChange((state) => {
    if (state === 'connecting') connection.close()
  })
  await expect(connection.connect()).rejects.toThrow('connection closed')
  expect(open).not.toHaveBeenCalled()
})

it('backs off to a cap and rejects the initial connection when the retry budget runs out', async () => {
  const attach = vi.fn().mockRejectedValue(new Error('offline'))
  const connection = new TerminalConnection({ attach, open: vi.fn() }, 'term', undefined, {
    baseDelayMs: 10, maxDelayMs: 25, maxAttempts: 3
  })
  const failed = expect(connection.connect()).rejects.toThrow('offline')
  for (const [index, delay] of [10, 20, 25].entries()) {
    await vi.advanceTimersByTimeAsync(delay - 1)
    expect(attach).toHaveBeenCalledTimes(index + 1)
    await vi.advanceTimersByTimeAsync(1)
    expect(attach).toHaveBeenCalledTimes(index + 2)
  }
  await failed
  expect(connection.state).toBe('closed')
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['browser', 'terminal'])('resets %s retries on open and cancels a scheduled retry on close', async (service) => {
  const sockets: AgentSocketHandlers[] = []
  const issue = vi.fn(async () => ({ ticket: 'ticket-' + sockets.length, state: stateView(undefined) }))
  function open(handlers: AgentSocketHandlers) {
    sockets.push(handlers)
    queueMicrotask(handlers.onOpen)
    return { send: vi.fn(), close: vi.fn() }
  }
  const options = { maxAttempts: 1 }
  const connection = service === 'browser'
    ? new BrowserConnection({ open: issue, socket: (_, handlers) => open(handlers) }, 's', options)
    : new TerminalConnection({ attach: issue, open: (_, __, handlers) => open(handlers) }, 'term', undefined, options)
  await connection.connect()
  sockets[0]!.onClose(1006, '')
  expect(connection.state).toBe('reconnecting')
  await vi.advanceTimersByTimeAsync(250)
  expect(connection.state).toBe('open')
  sockets[1]!.onClose(1006, '')
  expect(vi.getTimerCount()).toBe(1)
  connection.close()
  expect(vi.getTimerCount()).toBe(0)
  await vi.advanceTimersByTimeAsync(5000)
  expect(issue).toHaveBeenCalledTimes(2)
  expect(connection.state).toBe('closed')
})

it('does not retry a disabled connection', async () => {
  const open = vi.fn().mockRejectedValue(new Error('offline'))
  const connection = new BrowserConnection({ open, socket: vi.fn() }, 's', { reconnect: false })
  await expect(connection.connect()).rejects.toThrow('offline')
  expect(vi.getTimerCount()).toBe(0)
  expect(connection.state).toBe('closed')
})
