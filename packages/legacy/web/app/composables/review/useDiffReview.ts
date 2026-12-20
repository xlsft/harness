import { newUuid } from '~~/modules/platform/identity'
import { computed, watchEffect } from 'vue'
import type { DiffComment } from '~/lib/review'
import type { SessionState } from '~/lib/session/types'
import { threads } from '~/lib/files/threads'

interface Draft {
  id: string
  uuid: string
  comments: DiffComment[]
  message: string
  reply?: string
  sending?: boolean
}

/**
 * Keeps sent comments and replies with their original session across pane remounts.
 * @param session Current session and its transcript.
 * @returns Writable comment model, thread resolver and reply command.
 */
export function useDiffReview(session: () => SessionState) {
  const store = useSessionStore()
  const reviews = useState<Record<string, DiffComment[]>>('diff-comments', () => ({}))

  const drafts = useState<Record<string, Draft[]>>('diff-delivery', () => ({}))
  const pending = computed<Draft[]>(() => drafts.value[session().meta.id] ?? [])

  const methods = {
    accept(draft: Draft) {
      const { id, message, comments, reply } = draft
      const list = drafts.value[id]
      const index = list?.findIndex(item => item.uuid === draft.uuid) ?? -1
      if (!list || index < 0) return
      list.splice(index, 1)
      const existing = reviews.value[id] ?? []
      if (reply) {
        const owner = existing.find(entry => entry.id === reply)
        if (owner) owner.thread = [...(owner.thread ?? []), { text: comments[0]!.text, message }]
        return
      }
      reviews.value[id] = [...existing, ...comments.map(comment => ({
        ...comment, sent: true, thread: [{ text: comment.text, message }]
      }))]
    },
    confirmed(draft: Draft) {
      const current = session()
      return current.meta.id === draft.id && (current.delivered[draft.uuid] || current.queue.some(item => item.id === draft.uuid)
        || current.items.some(item => item.kind === 'user' && item.clientIds?.includes(draft.uuid)))
    },
    async send(draft: Draft) {
      if (draft.sending || draft.id !== session().meta.id) return
      if (methods.confirmed(draft)) return methods.accept(draft)
      draft.sending = true
      try {
        await store.send(draft.id, draft.message, undefined, draft.uuid)
        methods.accept(draft)
      } catch {
        if (methods.confirmed(draft)) return methods.accept(draft)
        draft.sending = undefined
      }
    },
    submit(comments: DiffComment[], reply?: string) {
      const { id, cwd } = session().meta
      const list = drafts.value[id] ??= []
      list.push({ id, comments, message: threads.format(comments, cwd), uuid: newUuid(), reply })
      return methods.send(drafts.value[id]!.at(-1)!)
    }
  }

  const comments = computed<DiffComment[]>({
    get: () => reviews.value[session().meta.id] ?? [],
    set: (list) => {
      reviews.value[session().meta.id] = list.filter(comment => comment.sent)
      const fresh = list.filter(comment => !comment.sent)
      if (fresh.length) void methods.submit(fresh)
    }
  })

  function onReply(comment: DiffComment, text: string) {
    if (!comments.value.some(entry => entry.id === comment.id)) return
    return methods.submit([{ ...comment, text }], comment.id)
  }

  watchEffect(() => {
    for (const draft of [...pending.value]) {
      if (methods.confirmed(draft)) methods.accept(draft)
    }
  })

  const threadOf = (comment: DiffComment) => threads.resolve(comment, session().items)
  return { comments, onReply, threadOf, pending, retry: methods.send }
}
