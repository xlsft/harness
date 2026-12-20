// BrowserConnection: the live view of a session's browser, over the client's browser WebSocket.
//
// Wire format (packages/client/browser/socket.go, proto/harness/agent/v1/browser.proto): the socket is
// GET <agent URL>/harness.agent.v1.Browser/socket with the subprotocols ["harness-browser.v1", "ticket.<ticket>"];
// the ticket is one-time and short-lived, from OpenBrowser. Binary frames from the client are screencast frames:
// [uint32 big-endian header length][header JSON][JPEG]. Text frames are JSON messages:
//   received: {"type":"state","state":...}, {"type":"action","action":...}, {"type":"error","message":"..."},
//             {"type":"cursor","tab":"t1","cursor":"pointer"}, {"type":"closed","reason":"..."} (the browser stopped)
//   sent:     navigate, back, forward, reload, stop, devTools, newTab, closeTab, switchTab, viewport, mouse, key, paste, takeover
//
// When the socket drops (the client restarted its listener, the network blipped), the connection asks for a fresh
// ticket and reconnects with backoff. It stops for good when the browser closes, on close(), or after too many
// failed attempts in a row.

import { createSocketRetry, type SocketRetryOptions } from '~~/modules/rpc/runtime/socket.retry'
import { createAgentSocketOpener, createSocketEvent, resolveAgentSocketUrl, type AgentSocketHandlers } from '~~/modules/rpc/runtime/socket'
import { fromJson, type JsonValue } from '@bufbuild/protobuf'
import { BrowserActionSchema, BrowserStateSchema } from '~/gen/harness/agent/v1/browser_pb'
import { actionView, stateView, type BrowserActionVM, type BrowserFrame, type BrowserKeyInput, type BrowserMouseInput, type BrowserStateVM, type ViewportPreset } from './state'

export const BROWSER_SOCKET_PATH = '/harness.agent.v1.Browser/socket'
export const BROWSER_SUBPROTOCOL = 'harness-browser.v1'
/** Ticket prefix used by the browser socket subprotocol. */
export { TICKET_PROTOCOL_PREFIX as BROWSER_TICKET_PREFIX } from '~~/modules/rpc/runtime/socket'

export type BrowserConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'

/** Reconnect limits for a browser connection. */
export type BrowserConnectionOptions = SocketRetryOptions

/** Callbacks supplied by the browser connection for each socket. */
export type BrowserSocketHandlers = AgentSocketHandlers

export interface BrowserSocket {
  send: (data: string) => void
  close: () => void
}

export interface BrowserLink {
  // OpenBrowser: starts the browser if needed. first is true for the first call of a connection (the one that
  // carries the url and viewport options).
  open: (sessionId: string, first: boolean) => Promise<{ state: BrowserStateVM, ticket: string }>
  socket: (ticket: string, handlers: BrowserSocketHandlers) => BrowserSocket
}

/** Decodes a binary frame; undefined when it is malformed. */
export function parseFrame(data: ArrayBuffer | Uint8Array): BrowserFrame | undefined {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  if (bytes.length < 4) return undefined
  const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0)
  if (4 + n > bytes.length) return undefined
  let h: { tab?: string, seq?: number, width?: number, height?: number, scale?: number, scrollX?: number, scrollY?: number, ts?: number, mime?: string }
  try {
    h = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + n)))
  } catch {
    return undefined
  }
  return {
    tabId: h.tab ?? '',
    seq: h.seq ?? 0,
    width: h.width ?? 0,
    height: h.height ?? 0,
    scale: h.scale ?? 1,
    scrollX: h.scrollX ?? 0,
    scrollY: h.scrollY ?? 0,
    timestamp: h.ts ?? 0,
    mime: h.mime ?? 'image/jpeg',
    data: bytes.buffer instanceof ArrayBuffer ? new Uint8Array(bytes.buffer, bytes.byteOffset + 4 + n, bytes.length - 4 - n) : bytes.slice(4 + n)
  }
}

// Commands sent while (re)connecting wait here (navigation and viewport changes, not mouse moves).
const MAX_QUEUED_COMMANDS = 32

export class BrowserConnection {
  readonly sessionId: string
  state: BrowserConnectionState = 'idle'
  // The browser's latest state (undefined until the first one arrives).
  browser?: BrowserStateVM
  dock?: BrowserDock
  // Why the connection ended: the browser's close reason, or the error it gave up on.
  closedReason = ''
  error?: unknown

  private link: BrowserLink
  private readonly retries: ReturnType<typeof createSocketRetry>
  private socket?: BrowserSocket
  private everOpen = false
  private opened = false
  private queue: string[] = []
  private ready?: Promise<void>
  private settle?: { resolve: () => void, reject: (err: unknown) => void }

  private readonly cursorEvent = createSocketEvent<[cursor: string, tab: string]>()
  private readonly frameEvent = createSocketEvent<[frame: BrowserFrame]>()
  private readonly stateEvent = createSocketEvent<[state: BrowserStateVM]>()
  private readonly actionEvent = createSocketEvent<[action: BrowserActionVM]>()
  private readonly errorEvent = createSocketEvent<[message: string]>()
  private readonly connectionEvent = createSocketEvent<[state: BrowserConnectionState]>()

  constructor(link: BrowserLink, sessionId: string, opts: BrowserConnectionOptions = {}) {
    this.link = link
    this.sessionId = sessionId
    this.retries = createSocketRetry(() => this.dial(), opts)
  }

  /** Subscribe to CSS cursor changes for the active tab. Returns an unsubscribe function. */
  readonly onCursor = this.cursorEvent.subscribe

  /** A screencast frame of the active tab. Returns an unsubscribe function. */
  readonly onFrame = this.frameEvent.subscribe

  /** Tabs, URLs, titles, loading, viewport, console errors: on connect and on every change. */
  readonly onState = this.stateEvent.subscribe

  /** The agent acts in the browser (the overlay). The same actions come as BrowserAction session events. */
  readonly onAction = this.actionEvent.subscribe

  /** A command failed (a bad URL, a closed tab). */
  readonly onError = this.errorEvent.subscribe

  /** Subscribe to changes in connection state. */
  readonly onConnectionChange = this.connectionEvent.subscribe

  /** Connects (once; later calls return the same promise). Resolves when the socket is first open. */
  connect(): Promise<void> {
    if (!this.ready) {
      this.ready = new Promise<void>((resolve, reject) => {
        this.settle = { resolve, reject }
      })
      this.ready.catch(() => {})
      void this.dial()
    }
    return this.ready
  }

  navigate(url: string) {
    this.command({ type: 'navigate', url })
  }

  back() {
    this.command({ type: 'back' })
  }

  forward() {
    this.command({ type: 'forward' })
  }

  reload() {
    this.command({ type: 'reload' })
  }

  stop() {
    this.command({ type: 'stop' })
  }

  /** Show Chrome DevTools for the current page or close the active inspector. */
  toggleDevTools() {
    this.live({ type: 'devTools' })
  }

  newTab(url = '') {
    this.command({ type: 'newTab', url })
  }

  closeTab(tab: string) {
    this.command({ type: 'closeTab', tab })
  }

  switchTab(tab: string) {
    this.command({ type: 'switchTab', tab })
  }

  // scale is the page's device pixel ratio (the display's, for custom/desktop); 0 keeps the preset's.
  setViewport(preset: ViewportPreset, width = 0, height = 0, scale = 0) {
    this.command({ type: 'viewport', preset, width, height, scale })
  }

  /** Mouse input in page CSS px; dropped while not connected. */
  mouse(input: BrowserMouseInput) {
    this.live({ type: 'mouse', ...input })
  }

  /** Keyboard input; dropped while not connected. */
  key(input: BrowserKeyInput) {
    this.live({ type: 'key', ...input })
  }

  paste(text: string, tab?: string) {
    this.live({ type: 'paste', text, tab })
  }

  /** The user takes the browser over (the agent's action tools fail) or hands it back. */
  takeover(on: boolean) {
    this.command({ type: 'takeover', on })
  }

  /** Disconnects for good. The browser keeps running on the client (stop it with closeBrowser). */
  close() {
    if (this.state === 'closed') return
    this.stop_('', new Error('connection closed'))
  }

  // A command that must not be lost: queued while (re)connecting.
  private command(msg: Record<string, unknown>) {
    const text = JSON.stringify(msg)
    if (this.state === 'open' && this.socket) this.socket.send(text)
    else if (this.state !== 'closed' && this.queue.length < MAX_QUEUED_COMMANDS) this.queue.push(text)
  }

  // Input is only meaningful for the page shown now.
  private live(msg: Record<string, unknown>) {
    if (this.state === 'open' && this.socket) this.socket.send(JSON.stringify(msg))
  }

  private setState(s: BrowserConnectionState) {
    if (this.state === s) return
    this.state = s
    this.connectionEvent.emit(s)
  }

  private over() {
    return this.state === 'closed'
  }

  private stop_(reason: string, err?: unknown) {
    this.retries.reset()
    const sock = this.socket
    this.socket = undefined
    this.queue = []
    this.closedReason = reason
    sock?.close()
    if (err !== undefined && !this.everOpen) this.settle?.reject(err)
    this.setState('closed')
  }

  private async dial() {
    if (this.over()) return
    this.setState(this.everOpen ? 'reconnecting' : 'connecting')
    // A state listener may close the connection synchronously.
    if (this.over()) return
    let ticket: string
    try {
      const res = await this.link.open(this.sessionId, !this.opened)
      if (this.over()) return
      this.opened = true
      ticket = res.ticket
      this.dock = undefined
      this.setBrowser(res.state)
    } catch (err) {
      if (!this.over()) this.retry(err)
      return
    }
    if (this.over()) return
    try {
      this.openSocket(ticket)
    } catch {
      // The browser rejected the URL, protocol or security context before any network request.
      // Constructor errors may include a one-time protocol ticket, so keep them out of the UI.
      const error = new Error('Unable to open browser socket')
      this.error = error
      this.stop_('Unable to open browser socket', error)
    }
  }

  private openSocket(ticket: string) {
    const sock: BrowserSocket = this.link.socket(ticket, {
      onOpen: () => {
        if (this.socket !== sock) return
        this.retries.reset()
        this.everOpen = true
        this.setState('open')
        for (const m of this.queue) sock.send(m)
        this.queue = []
        this.settle?.resolve()
      },
      onMessage: (data) => {
        if (this.socket !== sock) return
        if (typeof data === 'string') {
          this.message(data)
        } else {
          const f = parseFrame(data)
          if (f) this.frameEvent.emit(f)
        }
      },
      onClose: (code, reason) => {
        if (this.socket !== sock) return
        this.socket = undefined
        if (this.over()) return
        this.retry(new Error(`browser socket closed (${code}${reason ? `: ${reason}` : ''})`))
      }
    })
    this.socket = sock
  }

  private retry(err: unknown) {
    if (!this.retries.schedule()) {
      this.error = err
      this.stop_(err instanceof Error ? err.message : String(err), err)
      return
    }
    this.setState(this.everOpen ? 'reconnecting' : 'connecting')
  }

  private setBrowser(s: BrowserStateVM) {
    this.browser = s
    this.stateEvent.emit(s)
  }

  private message(text: string) {
    let msg: { type?: string, cursor?: string, dock?: BrowserDock | null, tab?: string, state?: JsonValue, action?: JsonValue, message?: string, reason?: string }
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    switch (msg.type) {
      case 'cursor':
        if (msg.tab && (msg.tab === this.browser?.activeTabId || msg.tab === this.dock?.id) && typeof msg.cursor === 'string' && /^[a-z-]+$/.test(msg.cursor)) {
          this.cursorEvent.emit(msg.cursor, msg.tab)
        }
        break
      case 'state':
        this.dock = msg.dock ?? undefined
        if (msg.state !== undefined) this.setBrowser(stateView(fromJson(BrowserStateSchema, msg.state, { ignoreUnknownFields: true })))
        break
      case 'action':
        if (msg.action !== undefined) this.actionEvent.emit(actionView(fromJson(BrowserActionSchema, msg.action, { ignoreUnknownFields: true })))
        break
      case 'error':
        this.errorEvent.emit(msg.message ?? '')
        break
      case 'closed':
        this.stop_(msg.reason ?? 'closed')
        break
    }
  }
}

/** The browser socket URL for an agent URL (http → ws, https → wss; a path prefix is kept). */
export function browserSocketUrl(agentUrl: string) {
  return resolveAgentSocketUrl(agentUrl, BROWSER_SOCKET_PATH)
}

/** Opens browser sockets with the page's WebSocket (the ticket goes in a subprotocol entry, never the URL). */
export function webSocketOpener(agentUrl: string, WS?: typeof WebSocket): BrowserLink['socket'] {
  return createAgentSocketOpener(browserSocketUrl(agentUrl), BROWSER_SUBPROTOCOL, WS)
}

/** Page rectangle in the native Chrome DevTools surface, in CSS pixels. */
export interface BrowserDock {
  id: string
  x: number
  y: number
  width: number
  height: number
  outerWidth: number
  outerHeight: number
}
