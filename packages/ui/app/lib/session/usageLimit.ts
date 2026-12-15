import { UsageLimit_State, type UsageLimit } from '~/gen/harness/agent/v1/agent_pb'
import type { UsageLimitStateName, UsageLimitVM } from './types'

/** Wire states used by usage reports in both snapshots and streamed events. */
export const USAGE_LIMIT_CODES: Readonly<Record<UsageLimitStateName, UsageLimit_State>> = {
  near: UsageLimit_State.NEAR,
  wrap_up: UsageLimit_State.WRAP_UP,
  reached: UsageLimit_State.REACHED,
  cleared: UsageLimit_State.CLEARED
}

const names = new Map(Object.entries(USAGE_LIMIT_CODES).map(([name, code]) => [code, name as UsageLimitStateName]))

/**
 * @param code State from an agent usage report.
 * @returns The matching state name, or undefined for an unknown code.
 */
export function usageLimitStateName(code: UsageLimit_State) {
  return names.get(code)
}

/**
 * @param u Usage report from a session snapshot or event.
 * @returns The display data for recognized states, with the provider ID as a fallback label.
 */
export function usageLimitVM(u: UsageLimit | undefined): UsageLimitVM | undefined {
  const state = u ? usageLimitStateName(u.state) : undefined
  if (!u || !state) return undefined
  return {
    state,
    providerName: u.providerName || u.providerId,
    windowLabel: u.windowLabel,
    usedPercent: u.usedPercent,
    resetsAt: u.resetsAt,
    balanceText: u.balanceText,
    wrappedUp: u.wrappedUp,
    interrupted: u.interrupted,
    autoContinue: u.autoContinue
  }
}
