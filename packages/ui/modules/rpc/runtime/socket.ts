/** Shared subprotocol prefix for a one-use agent ticket. */
export const TICKET_PROTOCOL_PREFIX = 'ticket.'

/** Events consumed by browser and terminal links, including binary frames from mocks. */
export interface AgentSocketHandlers {
  onOpen: () => void
  onMessage: (data: string | ArrayBuffer | Uint8Array) => void
  onClose: (code: number, reason: string) => void
}

/**
 * @returns A per-connection event with an unsubscribe callback for each subscription.
 * Listeners added or removed during dispatch affect the next emission.
 */
export function createSocketEvent<Args extends unknown[]>() {
  const listeners = new Set<(...args: Args) => void>()
  return {
    subscribe(listener: (...args: Args) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    emit(...args: Args) {
      for (const listener of [...listeners]) listener(...args)
    }
  }
}

/**
 * @param agentUrl HTTP base URL, optionally mounted under a path prefix.
 * @param path Service path beginning with a slash.
 * @returns WebSocket endpoint without query parameters or a fragment.
 */
export function resolveAgentSocketUrl(agentUrl: string, path: string) {
  const url = new URL(agentUrl)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = url.pathname.replace(/\/+$/, '') + path
  url.search = ''
  url.hash = ''
  return url.toString()
}

/**
 * @param url Resolved agent socket endpoint.
 * @param protocol Service subprotocol offered before each one-use ticket.
 * @param WS Native or injected WebSocket constructor.
 * @returns An opener that binds one ticket and its callbacks to each socket.
 */
export function createAgentSocketOpener(url: string, protocol: string, WS: typeof WebSocket = globalThis.WebSocket) {
  return (ticket: string, handlers: AgentSocketHandlers) => {
    const socket = new WS(url, [protocol, TICKET_PROTOCOL_PREFIX + ticket])
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => handlers.onOpen()
    socket.onmessage = event => handlers.onMessage(event.data as string | ArrayBuffer)
    socket.onclose = event => handlers.onClose(event.code, event.reason)
    return {
      send: (data: string | Uint8Array<ArrayBuffer>) => socket.send(data),
      close() {
        socket.onopen = socket.onmessage = socket.onclose = null
        socket.close(1000)
      }
    }
  }
}
