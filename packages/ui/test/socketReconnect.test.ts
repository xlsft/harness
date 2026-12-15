import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BrowserConnection } from '~/lib/browser/connection'
import { stateView } from '~/lib/browser/types'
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
