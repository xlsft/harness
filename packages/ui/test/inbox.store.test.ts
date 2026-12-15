import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { InboxChangeSchema, ListInboxResponseSchema } from '~/gen/harness/agent/v1/inbox_pb'
import { InboxGroup, type InboxApi } from '~/lib/inbox/types'
import { useSessionStore } from '~/stores/session.store'
import { useInboxStore } from '~/stores/inbox.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

describe('inbox subscription', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('keeps events received during refresh', async () => {
    const inbox = useInboxStore()
    const api = useSessionStore().transport!.inbox()
    const stream = Promise.withResolvers<Parameters<InboxApi['watch']>[0]>()
    vi.spyOn(api, 'watch').mockImplementation((handlers, signal) => {
      stream.resolve(handlers)
      return new Promise(resolve => signal.addEventListener('abort', () => resolve()))
    })
    const pending = inbox.start()
    const handlers = await stream.promise
    const refresh = inbox.refresh()
    handlers.onChange(create(InboxChangeSchema, { item: { sessionId: 'live', group: InboxGroup.RUNNING } }), [])
    await refresh
    inbox.stop()
    await pending
    expect(inbox.view.groups.get(InboxGroup.RUNNING)?.items.some(item => item.sessionId === 'live')).toBe(true)
  })

  it('never subscribes after the page closes during the initial request', async () => {
    const inbox = useInboxStore()
    const api = useSessionStore().transport!.inbox()
    const watch = vi.spyOn(api, 'watch')
    const delayed = Promise.withResolvers<ReturnType<typeof create<typeof ListInboxResponseSchema>>>()
    vi.spyOn(api, 'list').mockReturnValueOnce(delayed.promise)
    const pending = inbox.start()
    inbox.stop()
    delayed.resolve(create(ListInboxResponseSchema))
    await pending
    expect(watch).not.toHaveBeenCalled()
  })
})
