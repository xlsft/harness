/** Commands delivered to the embedded session UI. */
export type ToPage
  = | { type: 'add-context', path: string, lineStart: number, lineEnd: number }
    | { type: 'add-text', text: string }
    | { type: 'new-session', folder: string }
    | { type: 'interrupt' }
    | { type: 'focus-composer' }
    | { type: 'theme', kind: 'light' | 'dark' }
    | { type: 'probe' }

/** Messages emitted by the session UI and its bootstrap script. */
export type FromPage
  = | { type: 'ready', connected: boolean, error: string }
    | { type: 'session', id: string, cwd: string }
    | { type: 'open-file', path: string, line: number, endLine: number }
    | { type: 'open-diff', sessionId: string, path: string }
    | { type: 'connection-lost' }
    | { type: 'context-added', mention: string }
    | { type: 'probe-result', text: string, elements: number }
    | { type: 'blocked', directive: string, uri: string }

/**
 * @param value Untrusted webview event payload.
 * @returns Whether the event has the fields needed by its editor handler.
 */
export function isPageMessage(value: unknown): value is FromPage {
  if (!value || typeof value !== 'object') return false
  const message = value as Record<string, unknown>
  switch (message.type) {
    case 'ready':
      return typeof message.connected === 'boolean' && typeof message.error === 'string'
    case 'session':
      return typeof message.id === 'string' && typeof message.cwd === 'string'
    case 'open-file':
      return typeof message.path === 'string' && Number.isSafeInteger(message.line) && Number.isSafeInteger(message.endLine)
    case 'open-diff':
      return typeof message.sessionId === 'string' && typeof message.path === 'string'
    case 'connection-lost':
      return true
    case 'context-added':
      return typeof message.mention === 'string'
    case 'probe-result':
      return typeof message.text === 'string' && Number.isSafeInteger(message.elements)
    case 'blocked':
      return typeof message.directive === 'string' && typeof message.uri === 'string'
    default:
      return false
  }
}
