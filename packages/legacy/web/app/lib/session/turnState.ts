import type { SessionState, Status } from './types'

/**
 * @param status Latest listed or streamed session status.
 * @returns Whether the session has an active turn, including a turn waiting for input.
 */
export function isBusyStatus(status: Status | undefined): boolean {
  return status === 'working' || status === 'needs_input'
}

/**
 * @param session Current transcript snapshot.
 * @returns Whether a request still blocks this turn until the user replies.
 */
export function hasPendingInput(session: SessionState): boolean {
  return !!(session.pendingPermission || session.pendingQuestion || session.pendingPlan || session.pendingComputerAccess || session.pendingDemoReview)
}
