import { BackgroundReason } from '~/gen/harness/agent/v1/agent_pb'
import type { BackgroundReasonName } from './types'

const BACKGROUND_REASONS: Record<BackgroundReasonName, BackgroundReason> = {
  user: BackgroundReason.USER,
  queued_message: BackgroundReason.QUEUED_MESSAGE,
  agent: BackgroundReason.AGENT,
  auto: BackgroundReason.AUTO
}

const names = new Map(Object.entries(BACKGROUND_REASONS).map(([name, code]) => [code, name as BackgroundReasonName]))

/**
 * @param reason The recorded reason for moving a tool call to the background.
 * @returns The display reason, using agent for older events without a recorded reason.
 */
export function backgroundReasonName(reason: BackgroundReason): BackgroundReasonName {
  return names.get(reason) ?? 'agent'
}

/**
 * @param reason What triggered a background request.
 * @returns The generated reason code for the client.
 */
export function backgroundReasonPb(reason: BackgroundReasonName): BackgroundReason {
  return BACKGROUND_REASONS[reason]
}
