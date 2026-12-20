import { AttemptState, type Attempt, type AttemptCheck } from '~/gen/harness/agent/v1/agent_pb'

/** @returns The current progress or failure of an attempt. */
export function attemptStateText(a: Attempt): string {
  switch (a.state) {
    case AttemptState.PENDING: return tt('Waiting for its turn')
    case AttemptState.RUNNING: return tt('Working')
    case AttemptState.IDLE: return tt('Finished its turn')
    case AttemptState.FAILED: return a.error ? tt('Failed: {0}', [a.error]) : tt('Failed')
    case AttemptState.DISCARDING: return tt('Being removed')
    case AttemptState.DISCARDED: return tt('Discarded')
    default: return tt('Unknown')
  }
}

/** @returns The latest test outcome for the attempt. */
export function attemptCheckText(c: AttemptCheck): string {
  if (c.refused) return tt('Tests not run: a deny rule covers the command')
  if (c.timedOut) return tt('Tests ran out of time')
  return c.exitCode === 0 ? tt('Tests passed') : tt('Tests failed (exit {0})', [c.exitCode])
}
