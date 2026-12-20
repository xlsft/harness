import { storeToRefs } from 'pinia'
import { computed, onScopeDispose, ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useSessionNavigation } from '~/composables/session/useSessionNavigation'
import { errorText } from '~/lib/error'
import { CardRelationKind, type Card, type CardPatch } from '~/lib/issues/types'
import { useAccountStore } from '~/stores/account.store'
import { useWebChatStore } from '~/stores/webChat.store'
import { useWebRelayStore } from '~/stores/webRelay.store'
import { useIssuesStore } from '~/stores/issues.store'
import { useIssueDrafts } from './useIssueDrafts'

/**
 * Coordinate one keyed issue panel and keep its effects on the original connection.
 * @param selection Card ID or human-readable key used for the initial lookup.
 * @param events Notify the workspace after a change or close the deleted card.
 * @returns The initial read, selected card, independent drafts and panel actions.
 */
export function useIssueDetail(selection: string, events: { changed: () => void, close: () => void }) {
  const issues = useIssuesStore()
  const sessions = useSessionStore()
  const web = issues.serverOnly ? useWebChatStore() : undefined
  const relay = web ? useWebRelayStore() : undefined
  const account = useAccountStore()
  const commentRemoval = useSubmissionLock()
  const confirmingComment = ref<string>()
  const { openSession } = useSessionNavigation('link')
  const { detail, detailBoard: board, members } = storeToRefs(issues)
  const connection = issues.connection
  const state = ref<{ error?: string, confirming?: boolean }>({})
  const relKind = ref<string>(String(CardRelationKind.BLOCKED_BY))
  const { run: deleteOnce, pending: deleting } = useSubmissionLock()
  const card = computed(() => {
    const row = detail.value?.card
    return row?.id === selection || row?.key === selection ? row : undefined
  })
  const canEdit = computed<boolean>(() => !!board.value?.canEdit)
  let active = true
  let revision = 0
  onScopeDispose(() => {
    active = false
  })

  function current() {
    return active && connection === issues.connection
  }

  async function act(action: () => Promise<unknown>) {
    if (!current()) return
    const request = ++revision
    state.value.error = undefined
    try {
      await action()
    } catch (cause) {
      if (current() && request === revision) state.value.error = errorText(cause)
    }
  }

  async function refresh() {
    if (!current() || !card.value) return
    try {
      await issues.loadDetail(card.value.id)
    } finally {
      // The write succeeded even if reading the updated detail failed.
      if (current() && card.value) events.changed()
    }
  }

  function change(write: (selected: Card) => Promise<unknown>) {
    return act(async () => {
      if (!card.value) return
      await write(card.value)
      await refresh()
    })
  }

  const createDraft = useIssueDrafts(act)
  const comment = createDraft((_, raw) => card.value && issues.commentCard({ id: card.value.id, text: raw }), refresh)
  const relation = createDraft(other => card.value && issues.relate(card.value.id, Number(relKind.value), other), refresh)
  function canRemoveComment(authorId: string) {
    return current() && !!card.value && (!!board.value?.canConfigure || (!!authorId && authorId === account.profile?.id))
  }

  const actions = {
    canRemoveComment,
    save: (patch: CardPatch) => change(row => issues.updateCard(row.id, patch)),
    move: (stageId: string) => change(row => issues.moveCard(row.id, { stageId, expectedVersion: row.version })),
    toggleAssignee(id: string) {
      const ids = card.value?.assigneeIds ?? []
      return actions.save({ assigneeIds: ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id] })
    },
    retryOutput: () => change(row => issues.retryOutput(row.id)),
    unlink: (link: Card['relations'][number]) => change(row => issues.relate(row.id, link.kind, link.cardId, true)),
    deleteComment(id: string) {
      const entry = detail.value?.comments.find(item => item.id === id)
      if (!entry || !canRemoveComment(entry.authorId) || commentRemoval.pending.value) return
      if (confirmingComment.value !== id) {
        confirmingComment.value = id
        return
      }
      confirmingComment.value = undefined
      return commentRemoval.run(() => change(() => issues.deleteCardComment({ id })))
    },
    remove() {
      if (!state.value.confirming) {
        state.value.confirming = true
        return
      }
      return deleteOnce(() => act(async () => {
        if (!card.value) return
        await issues.deleteCard({ id: card.value.id })
        if (!current() || !card.value) return
        active = false
        events.changed()
        events.close()
      }))
    },
    startSession() {
      if (!current() || !card.value) return
      if (!web) return navigateTo({ path: '/', query: { new: '1', issue: card.value.id } })
      relay?.close()
      web.start(card.value.id, [card.value.key, card.value.title, card.value.description].filter(Boolean).join('\n'))
      return navigateTo('/')
    },
    openSession(id: string) {
      if (!web) return openSession(id)
      const remote = relay?.hosts.flatMap(host => host.sessions).find(session => session.id === id)
      if (remote) relay?.open(remote)
      else {
        relay?.close()
        void web.select(id)
      }
      return navigateTo('/')
    }
  }

  const linkedSessions = computed(() => card.value?.sessionIds.flatMap((id, index) => {
    const chat = web?.threads.find(item => item.id === id)
    const remote = relay?.hosts.flatMap(host => host.sessions).find(session => session.id === id)
    if (web && !chat && !remote) return []
    return [{ id, title: chat?.saved?.info?.title || remote?.title || sessions.sessions[id]?.meta.title || `session ${index + 1}` }]
  }) ?? [])

  return {
    confirmingComment, removingComment: commentRemoval.pending,
    ready: act(async () => {
      await issues.loadDetail(selection)
      if (current() && !board.value?.canConfigure && detail.value?.comments.length) void account.load()
    }), state, board, detail, members, card, canEdit,
    comment, relation, relKind, actions, deleting, linkedSessions
  }
}
