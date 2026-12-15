const INLINE_SHELLS_KEY = 'harness-inline-shells'
const INLINE_SHELLS_LIMIT = 200

type InlineShells = Record<string, { command: string, done: boolean }>

/** Persist which shell results belong to code blocks so replay can suppress duplicate transcript cards. */
export const inlineShells = {
  /** @returns The remembered command IDs on this device. */
  read(): InlineShells {
    try {
      return JSON.parse(localStorage.getItem(INLINE_SHELLS_KEY) ?? '{}')
    } catch {
      // Without local history, replay can still display shell output in the transcript.
      return {}
    }
  },

  /** @param commands Live command history. Only the most recent entries survive a reload. */
  save(commands: InlineShells) {
    try {
      const recent = Object.entries(commands).slice(-INLINE_SHELLS_LIMIT)
      localStorage.setItem(INLINE_SHELLS_KEY, JSON.stringify(Object.fromEntries(recent)))
    } catch {
      // A full or disabled cache does not prevent inline output in this window.
    }
  }
}
