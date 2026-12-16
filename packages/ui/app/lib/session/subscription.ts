import type { SessionEvent } from '~/gen/harness/agent/v1/agent_pb'
import type { SessionTransport, SubscribeHandlers } from '~~/modules/rpc/runtime/types'
import { getLifecycle, type SessionOwner } from './lifecycle'
import { EventPacer, isPacedEvent } from './pacing'
import { reduce } from './reducer'
import { createSessionReplay } from './replay'
import type { SessionState } from './types'

/** Allow two missed 15-second heartbeats before reopening a silent stream. */
export const STALL_MS = 35_000

/**
 * Follow one event log, delivering replay and paced live events in order.
 * @param owner The window's session snapshots, transport and active subscriptions.
 * @param id Session to follow from its last reduced event.
 * @param actions Store decisions triggered by stream events and recovery signals.
 */
export function subscribeSession(owner: SessionOwner & {
  sessions: Record<string, SessionState>
  transport: Pick<SessionTransport, 'subscribe'> | null
}, id: string, actions: {
  restart(reset?: boolean): void
  onEvent(event: SessionEvent, state: SessionState): void
  onIdle(): void
  onError(error: unknown): void
}) {
  const state = owner.sessions[id]
  if (!state || !owner.transport || owner.unsubscribers[id]) return
  const lifecycle = getLifecycle(owner)
  if (lifecycle.disposed) return

  const replay = createSessionReplay(owner.sessions, id)
  const pacing = new EventPacer<SessionEvent>(event => apply(event, true))
  // Trimming allows events already in flight to finish. Replacing a log discards them.
  let phase: 'open' | 'closed' | { trimmed: SessionState } = 'open'
  let heartbeats = false

  function canApply() {
    if (phase === 'closed' || lifecycle.disposed) return false
    return phase === 'open' || phase.trimmed === owner.sessions[id]
  }

  function watchStream() {
    if (!heartbeats || phase !== 'open') return
    lifecycle.watch(id, STALL_MS, () => {
      if (phase === 'open') actions.restart()
    })
  }

  function apply(event: SessionEvent, paced = false) {
    if (!canApply()) return
    const target = replay.state
    reduce(target, event)
    actions.onEvent(event, target)
    // An idle status in history says nothing about the current turn.
    if (!paced && (!heartbeats || replay.caughtUp) && target.meta.status === 'idle') actions.onIdle()
  }

  function drain() {
    pacing.flush()
    replay.flush()
  }

  function release() {
    // Stopping a transport may synchronously finish or replace other subscriptions.
    if (owner.unsubscribers[id] !== unsubscribe) return
    lifecycle.clearWatchdog(id)
    Reflect.deleteProperty(owner.unsubscribers, id)
  }

  function finish() {
    drain()
    if (phase !== 'open') return false
    phase = 'closed'
    release()
    return true
  }

  let stopped = false
  let stop: (() => void) | undefined
  function unsubscribe(replaced?: boolean) {
    if (stopped || phase === 'closed') return
    stopped = true
    if (replaced) phase = 'closed'
    drain()
    // Publishing a replay can replace the snapshot, so capture its identity after draining.
    if (!replaced) phase = { trimmed: replay.state }
    try {
      stop?.()
    } finally {
      release()
    }
  }

  const handlers: SubscribeHandlers = {
    onControl(control) {
      if (phase !== 'open') return
      pacing.flush()
      heartbeats = true
      watchStream()
      if (!replay.accept(control)) return actions.restart(true)
      if (!control.session) return
      lifecycle.clearRetry(id)
      if (replay.state.meta.status === 'idle') actions.onIdle()
    },
    onEvent(event) {
      if (!canApply()) return
      watchStream()
      if (replay.caughtUp && isPacedEvent(event)) return pacing.push(event)
      // Permission prompts, turn completion and other barriers must see every earlier delta.
      pacing.flush()
      apply(event)
    },
    onEnd: finish,
    onError(error) {
      if (finish()) actions.onError(error)
    }
  }

  // A synchronous control frame can replace this stream before its stop handle arrives.
  owner.unsubscribers[id] = unsubscribe
  try {
    stop = owner.transport.subscribe(id, state.lastSeq, handlers)
  } catch (error) {
    finish()
    throw error
  }
  if (stopped) stop()
}
