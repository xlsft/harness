import type { SessionEvent } from '~/gen/harness/agent/v1/agent_pb'
import { getLifecycle } from './lifecycle'
import { createSessionState } from './reducer'
import { subscribeSession } from './subscription'
import { isBusyStatus } from './turnState'
import type { Status } from './types'

const MAX_STREAMS = 4
const RETRY_MIN_MS = 1000
const RETRY_MAX_MS = 15_000

/** How long a busy stream may disagree with an idle session listing. */
export const RECONCILE_MS = 6000

/**
 * Distinguish a lost connection from a refused operation.
 * @param message Failure reported by the transport.
 * @returns Whether the client appears unreachable.
 */
export function isNetworkError(message: string) {
  return /unavailable|failed to fetch|load failed|networkerror|network error|connection (refused|reset|lost)/i.test(message)
}

type Owner = Parameters<typeof subscribeSession>[0] & {
  currentId: string
  connectionLost: boolean
  error: string
  isBusy(id: string): boolean
  quietly(request: Promise<unknown>): void
  refreshDeviceSettings(): Promise<void>
  pruneOutbox(id: string, event: SessionEvent): void
  updateSession(id: string, patch: { unread: boolean }): Promise<void>
  resume(id: string): Promise<void>
}

function defineStreamActions<Actions>(actions: Actions & ThisType<Owner & Actions>) {
  return actions
}

/** Coordinate event streams across sessions in one window, including recovery and retention. */
export const streamActions = defineStreamActions({
  // A streamed session shows a running turn the client lists as not running: tolerated for a moment (the list
  // and the stream race), then the stream is opened again to catch up.
  reconcile(id: string, listed: Status) {
    const { listedIdleSince } = getLifecycle(this)
    const s = this.sessions[id]
    if (!s || s.meta.remote || !this.isBusy(id) || isBusyStatus(listed)) {
      listedIdleSince.delete(id)
      return
    }
    const since = listedIdleSince.get(id)
    if (since === undefined) {
      listedIdleSince.set(id, Date.now())
      return
    }
    if (Date.now() - since < RECONCILE_MS) return
    listedIdleSince.delete(id)
    this.restartStream(id)
  },

  // Opens the session's stream again (after lastSeq, or from the start with `reset`, for another event log).
  restartStream(id: string, reset = false) {
    const stop = this.unsubscribers[id]
    if (stop) {
      stop(true)
      const rest = { ...this.unsubscribers }
      Reflect.deleteProperty(rest, id)
      this.unsubscribers = rest
    }
    const s = this.sessions[id]
    if (!s) return
    if (reset) this.sessions[id] = createSessionState(id, s.meta)
    this.subscribe(id)
  },

  // A broken stream of a session that still needs one is opened again, with backoff.
  retryStream(id: string) {
    getLifecycle(this).retry(id, RETRY_MIN_MS, RETRY_MAX_MS, () => {
      const needed = id === this.currentId || this.isBusy(id)
      if (needed && this.sessions[id] && !this.unsubscribers[id]) this.subscribe(id)
    })
  },

  // Leave HTTP/1.1 connections available for commands. The list poll covers trimmed sessions.
  trimStreams(reserve = false) {
    const needed = (id: string) => id === this.currentId || this.isBusy(id)
    const ids = Object.keys(this.unsubscribers)
    const drop = ids.filter(id => !needed(id))
    const kept = ids.filter(id => needed(id) && id !== this.currentId)
    const available = MAX_STREAMS - (reserve ? 1 : 0) - (this.unsubscribers[this.currentId] ? 1 : 0)
    while (kept.length > available) drop.push(kept.shift()!)
    if (!drop.length) return
    const rest = { ...this.unsubscribers }
    for (const id of drop) {
      rest[id]?.()
      Reflect.deleteProperty(rest, id)
    }
    this.unsubscribers = rest
  },

  // Opens the session's event stream (no-op while one is open).
  subscribe(id: string, resumed = false) {
    // A retry or background command can open a stream without going through open().
    if (this.transport && this.sessions[id] && !this.unsubscribers[id] && Object.keys(this.unsubscribers).length >= MAX_STREAMS) {
      this.trimStreams(true)
    }
    subscribeSession(this, id, {
      restart: reset => this.restartStream(id, reset),
      onIdle: () => {
        if (this.currentId !== id) this.trimStreams()
      },
      onEvent: (event, state) => {
        if (event.event.case === 'deviceSettingsChanged') this.quietly(this.refreshDeviceSettings())
        this.pruneOutbox(id, event)
        if (event.event.case === 'turnFinished' && this.currentId !== id && !state.meta.unread && !state.meta.remote) {
          this.quietly(this.updateSession(id, { unread: true }))
        }
      },
      onError: (err) => {
        const msg = err instanceof Error ? err.message : String(err)
        if (this.sessions[id]?.meta.remote) {
          this.error = msg
          if (isNetworkError(msg)) this.connectionLost = true
          return
        }
        // A listed session that is not live on the client (closed, or the client restarted): resume it
        // from its transcript, then subscribe again. Tried once per open.
        if (!resumed && /not open|not_found|not found/i.test(msg)) {
          this.resume(id).catch((e) => {
            if (getLifecycle(this).disposed || !this.sessions[id]) return
            this.sessions[id].meta.status = 'waiting_for_connection'
            this.error = e instanceof Error ? e.message : String(e)
            this.retryStream(id)
          })
          return
        }
        // Any other break (the client went away, a proxy cut the stream): try again, after lastSeq.
        this.sessions[id]!.meta.status = 'waiting_for_connection'
        this.error = msg
        if (isNetworkError(msg)) this.connectionLost = true
        this.retryStream(id)
      }
    })
  }
})
