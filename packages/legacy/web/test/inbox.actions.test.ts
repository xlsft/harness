import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useInboxActions } from '~/composables/inbox/useInboxActions'
import { InboxItemSchema, InboxRequest_Kind as Kind } from '~/gen/harness/agent/v1/inbox_pb'
import { useInboxStore } from '~/stores/inbox.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  const scope = effectScope()
  const actions = scope.run(useInboxActions)!
  return { actions, inbox: useInboxStore(), scope }
}

function permission(sessionId: string, requestId: string) {
  return create(InboxItemSchema, { sessionId, open: true, requests: [{ requestId, kind: Kind.PERMISSION, suggestedRules: ['once'] }] })
}

describe('inbox quick actions', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('only offers project controls on the originating client', () => {
    const { actions, scope } = setup()
    const item = create(InboxItemSchema, { projectRun: { id: 'run' }, requests: [{ kind: Kind.PROJECT_RUN }] })
    expect(actions.replies(item)).toHaveLength(1)
    item.remote = true
    expect(actions.replies(item)).toEqual([])
    scope.stop()
  })

  it('locks all alternatives until completion and keeps unrelated rows independent', async () => {
    const { actions, inbox, scope } = setup()
    const first = permission('a:b', 'c')
    const second = permission('a', 'b:c')
    const delayed = Promise.withResolvers<Awaited<ReturnType<typeof inbox.allow>>>()
    vi.spyOn(inbox, 'allow').mockReturnValue(delayed.promise)
    const deny = vi.spyOn(inbox, 'deny').mockRejectedValue(new Error('[failed] refused'))
    const [allow, always, reject] = actions.replies(first)
    expect(always?.title).toBe('once')
    const pending = allow!.run()
    await reject!.run()
    expect(deny).not.toHaveBeenCalled()
    await actions.replies(second)[2]!.run()
    expect(actions.error.value).toBe('refused')
    expect(actions.replies(first).every(choice => choice.pending)).toBe(true)
    delayed.resolve(undefined)
    await pending
    expect(actions.error.value).toBe('refused')
    expect(actions.replies(first)[0]?.pending).toBe(false)
    scope.stop()
  })

  it('retires pending controls and feedback when the server changes', async () => {
    const { actions, inbox, scope } = setup()
    const item = permission('a', 'r')
    const delayed = Promise.withResolvers<Awaited<ReturnType<typeof inbox.markRead>>>()
    vi.spyOn(inbox, 'markRead').mockReturnValue(delayed.promise)
    const previous = actions.markRead(item)
    const pending = previous.run()
    expect(actions.markRead(item).pending).toBe(true)
    useSessionStore().transport = markRaw(new MockTransport())
    expect(actions.markRead(item).pending).toBe(false)
    previous.run()
    expect(inbox.markRead).toHaveBeenCalledOnce()
    delayed.reject(new Error('old server'))
    await pending
    expect(actions.error.value).toBeUndefined()
    scope.stop()
  })

  it('offers only eligible decisions for the first request', () => {
    const { actions, scope } = setup()
    const item = permission('a', 'r')
    const request = item.requests[0]!
    request.oneTimeOnly = true
    expect(actions.replies(item)).toHaveLength(2)
    item.open = false
    expect(actions.replies(item)).toHaveLength(0)
    const question = create(InboxItemSchema, { open: true, requests: [
      { kind: Kind.QUESTION, questions: [{ options: ['Yes', 'No'] }] },
      { kind: Kind.PLAN }
    ] })
    expect(actions.replies(question).map(choice => choice.label)).toEqual(['Yes', 'No'])
    question.requests[0]!.questions[0]!.multiSelect = true
    expect(actions.replies(question)).toHaveLength(0)
    scope.stop()
  })
})
