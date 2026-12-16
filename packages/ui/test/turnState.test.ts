import { expect, it } from 'vitest'
import { createSessionState } from '~/lib/session/reducer'
import { hasPendingInput, isBusyStatus } from '~/lib/session/turnState'
import type { Status } from '~/lib/session/types'

const activity = {
  working: true,
  needs_input: true,
  waiting_for_connection: false,
  idle: false,
  ended: false,
  error: false
} satisfies Record<Status, boolean>

it('uses the same active states for listed and live turns', () => {
  for (const status of Object.keys(activity) as Status[]) expect(isBusyStatus(status)).toBe(activity[status])
  expect(isBusyStatus(undefined)).toBe(false)
})

it.each(['pendingPermission', 'pendingQuestion', 'pendingPlan', 'pendingComputerAccess', 'pendingDemoReview'] as const)('treats %s as blocking despite an unchanged live status', (field) => {
  const session = createSessionState('session')
  session.meta.status = 'working'
  expect(hasPendingInput(session)).toBe(false)
  session[field] = 'request'
  expect(hasPendingInput(session)).toBe(true)
})
