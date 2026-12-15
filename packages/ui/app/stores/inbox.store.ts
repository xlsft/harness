import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { useSessionClient } from '~/lib/session/client'
import { requestReplies } from '~/lib/session/requests'
import { errorText } from '~/lib/library/types'
import {
  addPage, applyChange, ControlProjectRunRequest_Action, emptyInbox, INBOX_GROUPS, markLocal, nextToLoad,
  type InboxChange, type InboxCount, type InboxGroup, type InboxRequest, type InboxView
} from '~/lib/inbox/types'

const INBOX_RECONNECT = 2000

type PendingChange = { change: InboxChange, counts: InboxCount[] }

/** Maintains the live inbox, including changes received while a refresh is in flight. */
export const useInboxStore = defineStore('inbox', () => {
  const { session, client } = useSessionClient()
  const api = computed(() => session.transport?.inbox())
  const state = {
    controller: undefined as AbortController | undefined,
    changes: undefined as PendingChange[] | undefined,
    active: false
  }
  const view = shallowRef<InboxView>(emptyInbox())
  const error = shallowRef<string>()

  // The buffer also identifies the read. A refresh supersedes any outstanding page.
  async function read(groups: readonly InboxGroup[], first: boolean) {
    const source = api.value
    if (!source) return
    const changes: PendingChange[] = []
    state.changes = changes
    try {
      const next = first ? emptyInbox() : view.value
      for (const group of groups) {
        const page = await source.list(group, first ? undefined : next.groups.get(group)!.next)
        if (state.changes !== changes) return
        addPage(next, group, page, first)
      }
      for (const { change, counts } of changes) applyChange(next, change, counts)
      view.value = { ...next }
      if (first) error.value = undefined
    } catch (reason) {
      if (state.changes === changes) error.value = errorText(reason)
    } finally {
      if (state.changes === changes) state.changes = undefined
    }
  }

  const methods = {
    refresh: () => read(INBOX_GROUPS, true),
    async loadMore(only?: InboxGroup) {
      if (state.changes) return
      const group = nextToLoad(view.value, only)
      if (group !== undefined) await read([group], false)
    },
    async start() {
      state.active = true
      state.controller?.abort()
      const source = api.value
      if (!source) return
      state.controller = new AbortController()
      const { signal } = state.controller
      while (!signal.aborted) {
        await methods.refresh()
        if (signal.aborted) return
        try {
          await source.watch({
            onChange(change, counts) {
              if (signal.aborted) return
              state.changes?.push({ change, counts })
              view.value = { ...applyChange(view.value, change, counts) }
            },
            onResync() {
              if (!signal.aborted) void methods.refresh()
            }
          }, signal)
        } catch (reason) {
          if (!signal.aborted) error.value = errorText(reason)
        }
        if (!signal.aborted) await new Promise(resolve => setTimeout(resolve, INBOX_RECONNECT))
      }
    },
    stop() {
      state.active = false
      state.controller?.abort()
      state.changes = undefined
    },
    async markRead(id: string, read: boolean) {
      const source = api.value
      if (!source) return
      view.value = { ...markLocal(view.value, [id], read) }
      try {
        await source.markRead([id], read)
      } catch (reason) {
        if (source === api.value) await methods.refresh()
        throw reason
      }
    },
    allow(id: string, request: InboxRequest, always = false) {
      const decision = always ? requestReplies.permission.always : requestReplies.permission.allow
      return client().respondToPermission(id, request.requestId, decision, always ? request.suggestedRules[0] : undefined)
    },
    deny: (id: string, request: string) => client().respondToPermission(id, request, requestReplies.permission.deny),
    answer(id: string, request: string, option: string) {
      const reply = requestReplies.answered([{ selected: [option], text: '', skipped: false }])
      return client().answerQuestion(id, request, reply)
    },
    approvePlan: (id: string, request: string) => client().respondToPlan(id, request, requestReplies.plan.manual),
    resume: (id: string, run: string) => client().projectRuns().control(run, ControlProjectRunRequest_Action.RESUME, undefined, id),
    interrupt: (id: string) => client().interrupt(id)
  }

  watch(api, () => {
    state.changes = undefined
    view.value = emptyInbox()
    error.value = undefined
    if (state.active) void methods.start()
  }, { flush: 'sync' })

  return { view: view as Readonly<typeof view>, error: error as Readonly<typeof error>, ...methods }
})
