const SHOWN_LIMIT = 200
const SHOWN_KEYS = { show: 'harness-shown', notification: 'harness-notified' }
type Kind = keyof typeof SHOWN_KEYS

/** Keep separate replay histories for pane requests and notifications. Each consumer owns its live list. */
export const shownHistory = {
  read(kind: Kind): string[] {
    if (typeof window === 'undefined') return []
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(SHOWN_KEYS[kind]) ?? '[]')
      return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []
    } catch {
      // Invalid or blocked storage cannot prevent new events from being shown.
      return []
    }
  },
  append(shown: readonly string[], id: string): string[] | null {
    return shown.includes(id) ? null : [...shown, id].slice(-SHOWN_LIMIT)
  },
  save(kind: Kind, shown: readonly string[]) {
    try {
      localStorage.setItem(SHOWN_KEYS[kind], JSON.stringify(shown))
    } catch {
      // The in-memory list still suppresses repeats until the page reloads.
      return
    }
  }
}
