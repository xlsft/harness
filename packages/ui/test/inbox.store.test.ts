import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { InboxChangeSchema, InboxCountSchema, ListInboxResponseSchema } from '~/gen/harness/agent/v1/inbox_pb'
import { InboxGroup, type InboxApi } from '~/lib/inbox/types'
import { useSessionStore } from '~/stores/session.store'
import { useInboxStore } from '~/stores/inbox.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

describe('inbox subscription', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  async function startInbox() {
    const inbox = useInboxStore()
    const api = useSessionStore().transport!.inbox()
    const stream = Promise.withResolvers<Parameters<InboxApi['watch']>[0]>()
    vi.spyOn(api, 'watch').mockImplementation((handlers, signal) => {
      stream.resolve(handlers)
      return new Promise(resolve => signal.addEventListener('abort', () => resolve()))
    })
    const pending = inbox.start()
    const handlers = await stream.promise
    return { inbox, api, pending, handlers }
  }

  it('disposes the active watch and rejects queued callbacks', async () => {
    const { inbox, api, handlers } = await startInbox()
    const signal = vi.mocked(api.watch).mock.calls[0]![1]
    const snapshot = inbox.view
    inbox.$dispose()
    handlers.onChange(create(InboxChangeSchema, { removedSessionId: 'late' }), [])
    expect(signal.aborted).toBe(true)
    expect(inbox.view).toBe(snapshot)
  })

  it('retires a finished stream before retry and cancels the delay on stop', async () => {
    const inbox = useInboxStore()
    const api = useSessionStore().transport!.inbox()
    const watch = vi.spyOn(api, 'watch').mockResolvedValue(undefined)
    vi.useFakeTimers()
    try {
      const pending = inbox.start()
      await vi.advanceTimersByTimeAsync(0)
      const [handlers] = watch.mock.calls[0]!
      const snapshot = inbox.view
      handlers.onChange(create(InboxChangeSchema, { removedSessionId: 'late' }), [])
      expect(inbox.view).toBe(snapshot)
      expect(vi.getTimerCount()).toBe(1)
      inbox.stop()
      expect(vi.getTimerCount()).toBe(0)
      await pending
      expect(watch).toHaveBeenCalledOnce()
    } finally {
      inbox.stop()
      vi.useRealTimers()
    }
  })

  it('keeps events received during refresh', async () => {
    const { inbox, pending, handlers } = await startInbox()
    const refresh = inbox.refresh()
    handlers.onChange(create(InboxChangeSchema, { item: { sessionId: 'live', group: InboxGroup.RUNNING } }), [])
    await refresh
    inbox.stop()
    await pending
    expect(inbox.view.groups.get(InboxGroup.RUNNING)?.items.some(item => item.sessionId === 'live')).toBe(true)
  })

  it('keeps a live removal and its counts when an older page arrives', async () => {
    const { inbox, api, pending, handlers } = await startInbox()
    const group = InboxGroup.FINISHED
    const page = await api.list(group, inbox.view.groups.get(group)!.next)
    const item = page.items[0]!
    const delayed = Promise.withResolvers<typeof page>()
    vi.spyOn(api, 'list').mockReturnValueOnce(delayed.promise)
    const loading = inbox.loadMore(group)
    const count = create(InboxCountSchema, { group, total: inbox.view.counts.get(group)!.total - 1 })
    handlers.onChange(create(InboxChangeSchema, { removedSessionId: item.sessionId }), [count])
    delayed.resolve(page)
    await loading
    inbox.stop()
    await pending
    expect(inbox.view.groups.get(group)?.items.some(row => row.sessionId === item.sessionId)).toBe(false)
    expect(inbox.view.counts.get(group)).toEqual(count)
  })

  it('releases obsolete paging on refresh without letting a late request unlock the current page', async () => {
    const inbox = useInboxStore()
    const api = useSessionStore().transport!.inbox()
    await inbox.refresh()
    const group = InboxGroup.FINISHED
    const page = await api.list(group, inbox.view.groups.get(group)!.next)
    const first = Promise.withResolvers<typeof page>()
    const second = Promise.withResolvers<typeof page>()
    const list = vi.spyOn(api, 'list').mockReturnValueOnce(first.promise)
    const old = inbox.loadMore(group)
    await inbox.refresh()
    list.mockClear().mockReturnValueOnce(second.promise)
    const current = inbox.loadMore(group)
    expect(list).toHaveBeenCalledOnce()
    first.reject(new Error('obsolete'))
    await old
    await inbox.loadMore(group)
    expect(list).toHaveBeenCalledOnce()
    expect(inbox.error).toBeUndefined()
    second.resolve(page)
    await current
    expect(inbox.view.groups.get(group)?.next).toBe(page.nextPageToken)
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
