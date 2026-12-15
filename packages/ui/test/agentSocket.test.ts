import { afterEach, expect, it, vi } from 'vitest'
import { webSocketOpener as browserOpener } from '~/lib/browser/connection'
import { webSocketOpener as terminalOpener } from '~/lib/terminal/connection'

afterEach(() => vi.unstubAllGlobals())

it.each(['Browser', 'Terminal'] as const)('opens a ticketed %s socket and detaches callbacks before closing', (service) => {
  const socket = {
    binaryType: 'blob',
    send: vi.fn(),
    close: vi.fn(),
    onopen: vi.fn(),
    onmessage: vi.fn(),
    onclose: vi.fn()
  }
  const WS = vi.fn(function () {
    return socket
  })
  vi.stubGlobal('WebSocket', WS)
  const url = 'https://example.test/agent///?debug=1#fragment'
  const handlers = { onOpen: vi.fn(), onMessage: vi.fn(), onClose: vi.fn() }
  const input = new Uint8Array([1, 2])
  const browser = browserOpener(url)
  const terminal = terminalOpener(url)
  if (service === 'Terminal') {
    terminal('term', 'first', handlers).send(input)
    expect(socket.send).toHaveBeenCalledWith(input)
  } else {
    browser('first', handlers).send('command')
    expect(socket.send).toHaveBeenCalledWith('command')
  }
  const endpoint = 'wss://example.test/agent/harness.agent.v1.' + service + '/socket'
  const protocol = 'harness-' + service.toLowerCase() + '.v1'
  expect(WS).toHaveBeenCalledWith(endpoint, [protocol, 'ticket.first'])
  expect(socket.binaryType).toBe('arraybuffer')
  socket.onopen()
  socket.onmessage({ data: 'control' })
  socket.onmessage({ data: input.buffer })
  socket.onclose({ code: 1001, reason: 'restart' })
  expect(handlers.onOpen).toHaveBeenCalledOnce()
  expect(handlers.onMessage.mock.calls).toEqual([['control'], [input.buffer]])
  expect(handlers.onClose).toHaveBeenCalledWith(1001, 'restart')
  const next = service === 'Terminal'
    ? terminal('term', 'second', handlers)
    : browser('second', handlers)
  expect(WS).toHaveBeenLastCalledWith(endpoint, [protocol, 'ticket.second'])
  socket.close.mockImplementation(() => {
    expect(socket).toMatchObject({ onopen: null, onmessage: null, onclose: null })
  })
  next.close()
  expect(socket.close).toHaveBeenCalledWith(1000)
})
