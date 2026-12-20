import { SessionStatus } from '~/gen/harness/agent/v1/agent_pb'
import type { Status } from '../types'

/**
 * @param status Session status received in a snapshot or event.
 * @returns The matching UI state, defaulting to idle.
 */
export function statusName(status: SessionStatus): Status {
  switch (status) {
    case SessionStatus.WORKING: return 'working'
    case SessionStatus.NEEDS_INPUT: return 'needs_input'
    case SessionStatus.WAITING_FOR_CONNECTION: return 'waiting_for_connection'
    case SessionStatus.ERROR: return 'error'
    default: return 'idle'
  }
}
