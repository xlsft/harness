import { computed } from 'vue'
import type { DiffComment } from '~/lib/review'
import type { SessionState } from '~/lib/session/types'
import { threads } from '~/lib/files/threads'

/**
 * Keeps sent comments and replies with their original session across pane remounts.
 * @param session Current session and its transcript.
 * @returns Writable comment model, thread resolver and reply command.
 */
export function useDiffReview(session: () => SessionState) {
  const store = useSessionStore()
  const reviews = useState<Record<string, DiffComment[]>>('diff-comments', () => ({}))

  // Store the message with each comment before sending so the next edit cannot send it again.
  const comments = computed<DiffComment[]>({
    get: () => reviews.value[session().meta.id] ?? [],
    set: (list) => {
      const { id, cwd } = session().meta
      const fresh = list.filter(comment => !comment.sent)
      if (!fresh.length) {
        reviews.value[id] = list
        return
      }
      const message = threads.format(fresh, cwd)
      reviews.value[id] = list.map(comment => comment.sent
        ? comment
        : {
            ...comment,
            sent: true,
            thread: [{ text: comment.text, message }]
          })
      void store.send(id, message)
    }
  })

  function onReply(comment: DiffComment, text: string) {
    const { id, cwd } = session().meta
    const list = reviews.value[id]
    if (!list?.some(entry => entry.id === comment.id)) return
    const message = threads.format([{ ...comment, text }], cwd)
    reviews.value[id] = list.map(entry => entry.id === comment.id
      ? { ...entry, thread: [...(entry.thread ?? []), { text, message }] }
      : entry)
    return store.send(id, message)
  }

  const threadOf = (comment: DiffComment) => threads.resolve(comment, session().items)
  return { comments, onReply, threadOf }
}
