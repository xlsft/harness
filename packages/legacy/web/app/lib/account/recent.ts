/** Storage key for the server selected in the desktop shell. */
export const LAST_SERVER = 'harness-server-url'
/** Storage key for a one-time desktop login request after switching accounts. */
export const AUTO_SIGN_IN = 'harness-sign-in-auto'
const SERVER_FALLBACK = 'http://localhost:3737'
const RECENT = 'harness-recent-accounts'
const MAX = 6

/** Last sign-in destination for this device. Managed machine settings take precedence. */
export const signInServer = {
  /** @returns The remembered server or the local default when storage is unavailable. */
  read(): string {
    try {
      return localStorage.getItem(LAST_SERVER) || SERVER_FALLBACK
    } catch {
      // Storage can be disabled. The server field still accepts a manual address.
      return SERVER_FALLBACK
    }
  },

  /**
   * @param server Address with surrounding whitespace and trailing slashes removed.
   * @param options An account switch also accepts a bare host and requests sign-in after reload.
   */
  remember(server: string, options?: { autoSignIn: boolean }) {
    const target = options?.autoSignIn && !/^https?:\/\//.test(server) ? `https://${server}` : server
    try {
      localStorage.setItem(LAST_SERVER, target)
      if (options?.autoSignIn) localStorage.setItem(AUTO_SIGN_IN, '1')
    } catch {
      // The login flow can continue manually when the device cannot remember the selection.
    }
  }
}

/** Account menu identity stored on this device without login credentials. */
export interface RecentAccount {
  server: string
  email: string
  name: string
  alias?: string
}

/** @returns Most recently used accounts first. */
export function recentAccounts(): RecentAccount[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT) || '[]')
    return Array.isArray(v) ? v.filter(a => a && typeof a.server === 'string' && typeof a.email === 'string').slice(0, MAX) : []
  } catch {
    return []
  }
}

/** @param a Signed-in account to put first in the account menu. */
export function rememberAccount(a: RecentAccount) {
  if (!a.server || !a.email) return
  try {
    const history = recentAccounts()
    // No response yet preserves the last name. An explicit empty name clears it for every account.
    const alias = a.alias ?? history.find(entry => entry.server === a.server)?.alias
    const rest = history.filter(entry => entry.server !== a.server || entry.email !== a.email)
    const next = [a, ...rest].slice(0, MAX).map(entry => entry.server === a.server ? { ...entry, alias } : entry)
    localStorage.setItem(RECENT, JSON.stringify(next))
  } catch {
    // Not remembered.
  }
}

/** @returns Whether to start sign-in now, consuming the request once. */
export function takeAutoSignIn(): boolean {
  try {
    const v = localStorage.getItem(AUTO_SIGN_IN) === '1'
    localStorage.removeItem(AUTO_SIGN_IN)
    return v
  } catch {
    return false
  }
}
