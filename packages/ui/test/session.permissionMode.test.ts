import { expect, it } from 'vitest'
import { PermissionMode } from '~/gen/harness/agent/v1/agent_pb'
import { permissionModeName, permissionModePb } from '~/lib/session/protocol/permissionMode'

it.each([
  ['default', PermissionMode.DEFAULT],
  ['plan', PermissionMode.PLAN],
  ['accept_edits', PermissionMode.ACCEPT_EDITS],
  ['dont_ask', PermissionMode.DONT_ASK],
  ['bypass', PermissionMode.BYPASS_PERMISSIONS],
  ['auto', PermissionMode.AUTO]
] as const)('maps %s consistently for session events and policy updates', (name, code) => {
  expect(permissionModeName(code)).toBe(name)
  expect(permissionModePb(name)).toBe(code)
})

it('reads old and unrecognized session modes as default', () => {
  expect(permissionModeName(PermissionMode.UNSPECIFIED)).toBe('default')
  expect(permissionModeName(-1 as PermissionMode)).toBe('default')
})
