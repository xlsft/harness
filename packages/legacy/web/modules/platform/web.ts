import { saveClientEndpoint, type ClientEndpoint } from './endpoint'

const WEB_CLIENT_FALLBACK_PORT = '7801'
const WEB_SIGN_IN_PATH = '/device?return=/'

function resolvePort(address: string): string {
  try {
    return new URL(address).port || WEB_CLIENT_FALLBACK_PORT
  } catch {
    // An incomplete address while typing keeps the default command usable.
    return WEB_CLIENT_FALLBACK_PORT
  }
}

/** Browser operations for the server-hosted console before a client connects. */
export const webHost = {
  signInPath: WEB_SIGN_IN_PATH,
  clientAddress: `http://127.0.0.1:${WEB_CLIENT_FALLBACK_PORT}`,

  /**
   * @param address Client address entered in the form.
   * @returns The local launch command scoped to the console's origin.
   */
  resolveCommand(address: string) {
    return `harness-client serve --listen 127.0.0.1:${resolvePort(address)} --cors-origin ${window.location.origin}`
  },

  /**
   * @param signal Lifetime of the requesting console.
   * @returns The signed-in server identity, if no further verification is required.
   */
  async readSession(signal: AbortSignal) {
    try {
      const response = await fetch('/api/auth/get-session', { signal, headers: { accept: 'application/json' } })
      if (!response.ok || signal.aborted) return
      const identity = await response.json() as { user?: { email: string }, session?: { mfaPending?: boolean } } | null
      if (signal.aborted) return
      if (identity?.session?.mfaPending) {
        window.location.href = WEB_SIGN_IN_PATH
        return
      }
      if (identity?.user) return { origin: window.location.origin, email: identity.user.email }
    } catch (error) {
      if (!signal.aborted) throw error
    }
  },

  /** @param endpoint Client settings to use when this tab reloads. */
  connect(endpoint: ClientEndpoint) {
    saveClientEndpoint(endpoint.url.trim(), endpoint.token.trim())
    window.location.href = '/'
  },

  /** End the browser session and return to the server root. */
  async signOut() {
    const response = await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    if (!response.ok) throw new Error(response.statusText || String(response.status))
    window.location.href = '/'
  }
}
