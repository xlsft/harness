import { createPinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import {
  RespondToPermissionRequest_Decision as Permission,
  RespondToPlanRequest_Decision as Plan
} from '~/gen/harness/agent/v1/agent_pb'
import { createSessionState } from '~/lib/session/reducer'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const store = useSessionStore(createPinia())
  store.transport = new MockTransport({ tick: 0 })
  store.sessions.s1 = createSessionState('s1')
  return { store, transport: store.transport, session: store.sessions.s1 }
}

describe('session request replies', () => {
  it.each([
    ['allow', Permission.ALLOW, '', ''],
    ['always', Permission.ALLOW_ALWAYS, 'Read(src/**)', ''],
    ['deny', Permission.DENY, '', 'Try another file']
  ] as const)('sends %s and leaves the permission pending until resolution', async (decision, value, rule, comment) => {
    const { store, transport, session } = setup()
    session.pendingPermission = 'p1'
    const reply = vi.spyOn(transport, 'respondToPermission').mockResolvedValue(undefined)
    await store.respondToPermission('s1', 'p1', decision, rule, comment)
    expect(reply).toHaveBeenCalledExactlyOnceWith('s1', 'p1', value, rule, comment)
    expect(session.pendingPermission).toBe('p1')
  })

  it.each([
    ['accept_edits', Plan.APPROVE_ACCEPT_EDITS, ''],
    ['manual', Plan.APPROVE_MANUAL, ''],
    ['keep_planning', Plan.KEEP_PLANNING, 'Add a test']
  ] as const)('sends %s with the plan feedback and waits for the stream', async (decision, value, feedback) => {
    const { store, transport, session } = setup()
    session.pendingPlan = 'p2'
    const reply = vi.spyOn(transport, 'respondToPlan').mockResolvedValue(undefined)
    await store.respondToPlan('s1', 'p2', decision, feedback)
    expect(reply).toHaveBeenCalledExactlyOnceWith('s1', 'p2', value, feedback)
    expect(session.pendingPlan).toBe('p2')
  })
})
