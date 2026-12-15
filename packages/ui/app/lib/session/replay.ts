import { toRaw } from 'vue'
import type { StreamControl } from '~~/modules/rpc/runtime/types'
import { applyLiveInfo } from './reducer'
import type { SessionState } from './types'

const REPLAY_MAX_MS = 20_000

function copyState(state: SessionState): SessionState {
  const raw = toRaw(state)
  try {
    return structuredClone(raw)
  } catch {
    // Nested Vue proxies cannot be cloned. Session snapshots also support JSON serialization.
    return JSON.parse(JSON.stringify(raw)) as SessionState
  }
}

/**
 * Buffer a first replay until the stream reports its live state or the display deadline expires.
 * @param sessions Session snapshots in the subscribing window.
 * @param id Session whose events this subscription receives.
 * @returns The current reduction target and replay controls for this subscription only.
 */
export function createSessionReplay(sessions: Record<string, SessionState>, id: string) {
  let draft: SessionState | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let caughtUp = false

  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (!draft) return
    const snapshot = draft
    draft = undefined
    snapshot.loading = false
    sessions[id] = snapshot
  }

  return {
    get state() {
      return draft ?? sessions[id]!
    },
    get caughtUp() {
      return caughtUp
    },
    accept(control: StreamControl) {
      const state = this.state
      // A sequence number is meaningful only within the event log that issued it.
      if (state.logId ? control.logId !== state.logId : state.lastSeq > 0) return false
      state.logId = control.logId
      if (control.session) {
        caughtUp = true
        applyLiveInfo(state, control.session)
        flush()
      } else if (!draft && !caughtUp && state.lastSeq === 0 && !state.items.length) {
        draft = copyState(state)
        state.loading = true
        timer = setTimeout(flush, REPLAY_MAX_MS)
      }
      return true
    },
    flush
  }
}
