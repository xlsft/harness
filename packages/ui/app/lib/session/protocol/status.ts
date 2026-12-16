import { CloudEnvironmentState, SessionStatus } from '~/gen/harness/agent/v1/agent_pb'
import type { CloudEnvironmentName, Status } from '../types'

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

const CLOUD_STATES: Partial<Record<CloudEnvironmentState, CloudEnvironmentName>> = {
  [CloudEnvironmentState.STARTING]: 'starting',
  [CloudEnvironmentState.RUNNING]: 'running',
  [CloudEnvironmentState.IDLE]: 'idle',
  [CloudEnvironmentState.REMOVED]: 'removed',
  [CloudEnvironmentState.FAILED]: 'failed',
  [CloudEnvironmentState.ENDED]: 'ended'
}

/**
 * @param state Environment state reported by the session or host service.
 * @returns The shared cloud label, empty for local or unknown states.
 */
export function cloudEnvironmentName(state: CloudEnvironmentState): CloudEnvironmentName {
  return CLOUD_STATES[state] ?? ''
}
