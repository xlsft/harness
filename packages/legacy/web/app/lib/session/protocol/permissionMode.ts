import { createNameIndex } from './names'
import { PermissionMode } from '~/gen/harness/agent/v1/agent_pb'
import type { PermissionModeName } from '../types'

/** Session mode codes shared by session creation, live changes and the policy API. */
export const PERMISSION_MODE_CODES: Readonly<Record<PermissionModeName, PermissionMode>> = {
  default: PermissionMode.DEFAULT,
  accept_edits: PermissionMode.ACCEPT_EDITS,
  plan: PermissionMode.PLAN,
  dont_ask: PermissionMode.DONT_ASK,
  bypass: PermissionMode.BYPASS_PERMISSIONS,
  auto: PermissionMode.AUTO
}

const names = createNameIndex(PERMISSION_MODE_CODES)

/**
 * @param mode Mode reported by a live or replayed session.
 * @returns The local name, falling back to the default for unknown or absent codes.
 */
export function permissionModeName(mode: PermissionMode): PermissionModeName {
  return names.get(mode) ?? 'default'
}

/**
 * @param mode The local name selected by the user or policy editor.
 * @returns Its generated protocol code.
 */
export function permissionModePb(mode: PermissionModeName): PermissionMode {
  return PERMISSION_MODE_CODES[mode] ?? PermissionMode.DEFAULT
}
