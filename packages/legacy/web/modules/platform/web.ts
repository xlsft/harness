const WEB_SESSION_KEY = 'harness.webSessionLink'
const WEB_SIGN_IN_PATH = '/device?return=/'

/** Browser operations for the server-hosted console before a client connects. */
export const webHost = {
  /** @returns The remote session named in a shared browser link. */
  sessionId() {
    const pending = window.sessionStorage.getItem(WEB_SESSION_KEY)
    window.sessionStorage.removeItem(WEB_SESSION_KEY)
    return new URLSearchParams(window.location.search).get('session') || pending || undefined
  },
  /**
   * @param signal Lifetime of the requesting console.
   * @param id Remote session link to retain through MFA.
   * @returns The signed-in server identity, if no further verification is required.
   */
  async readSession(signal: AbortSignal, id?: string) {
    try {
      const response = await fetch('/api/auth/get-session', { signal, headers: { accept: 'application/json' } })
      if (signal.aborted) return
      if (!response.ok && response.status !== 401) throw new Error('Session check failed')
      const identity = response.ok ? await response.json() as { user?: { email: string }, session?: { mfaPending?: boolean } } : undefined
      if (signal.aborted) return
      if (!identity?.user || identity.session?.mfaPending) {
        if (id) window.sessionStorage.setItem(WEB_SESSION_KEY, id)
        window.location.replace(WEB_SIGN_IN_PATH)
        return
      }
      return { origin: window.location.origin, email: identity.user.email }
    } catch (error) {
      if (!signal.aborted) throw error
    }
  },

  /** End the browser session and return to the server root. */
  async signOut() {
    const response = await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    if (!response.ok) throw new Error(response.statusText || String(response.status))
    window.location.href = '/'
  }
}
