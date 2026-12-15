import { create } from '@bufbuild/protobuf'
import { createPinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import {
  RespondToPermissionRequest_Decision as Permission,
  RespondToPlanRequest_Decision as Plan
} from '~/gen/harness/agent/v1/agent_pb'
import { InboxRequestSchema } from '~/gen/harness/agent/v1/inbox_pb'
import { useInboxStore } from '~/stores/inbox.store'
import { createSessionState } from '~/lib/session/reducer'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const pinia = createPinia()
  const store = useSessionStore(pinia)
  store.transport = new MockTransport({ tick: 0 })
  store.sessions.s1 = createSessionState('s1')
  return { store, pinia, transport: store.transport, session: store.sessions.s1 }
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

describe('inbox quick replies', () => {
  it('uses only the first suggested rule for always and preserves omitted optional arguments', async () => {
    const { pinia, store, transport } = setup()
    const inbox = useInboxStore(pinia)
    const request = create(InboxRequestSchema, { requestId: 'p', suggestedRules: ['Read(src/**)', 'Read(**)'] })
    const permission = vi.spyOn(transport, 'respondToPermission').mockResolvedValue(undefined)
    const plan = vi.spyOn(transport, 'respondToPlan').mockResolvedValue(undefined)
    await inbox.allow('other', request)
    await inbox.allow('other', request, true)
    await inbox.deny('other', 'p')
    await store.respondToPermission('s1', 'p', 'allow')
    expect(permission.mock.calls).toStrictEqual([
      ['other', 'p', Permission.ALLOW, undefined],
      ['other', 'p', Permission.ALLOW_ALWAYS, 'Read(src/**)'],
      ['other', 'p', Permission.DENY],
      ['s1', 'p', Permission.ALLOW, '', '']
    ])
    await inbox.approvePlan('other', 'plan')
    await store.respondToPlan('s1', 'plan', 'manual')
    expect(plan.mock.calls).toStrictEqual([
      ['other', 'plan', Plan.APPROVE_MANUAL],
      ['s1', 'plan', Plan.APPROVE_MANUAL, '']
    ])
  })

  it('requires a client for an inbox reply while disconnected transcript actions remain optional', async () => {
    const { pinia, store } = setup()
    const inbox = useInboxStore(pinia)
    store.transport = null
    expect(() => inbox.deny('s1', 'p')).toThrow('Not connected')
    await expect(store.respondToPermission('s1', 'p', 'deny')).resolves.toBeUndefined()
  })

  it('sends one choice through the current client and leaves question settlement to the stream', async () => {
    const { pinia, store, session } = setup()
    const inbox = useInboxStore(pinia)
    session.pendingQuestion = 'q'
    store.transport = new MockTransport({ tick: 0 })
    const reply = vi.spyOn(store.transport, 'answerQuestion').mockResolvedValue(undefined)
    await inbox.answer('s1', 'q', 'Blue')
    expect(reply).toHaveBeenCalledExactlyOnceWith('s1', 'q', {
      outcome: 'answered', answers: [{ selected: ['Blue'], text: '', skipped: false }]
    })
    expect(session.pendingQuestion).toBe('q')
  })
})
