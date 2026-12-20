import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import type { PatchLine, resolvePatchRows } from '~/lib/files/patch'
import type { DiffComment } from '~/lib/review'
import { locateAnchor } from '~/utils/diffAnchor'

type Anchor = Pick<DiffComment, 'side' | 'line' | 'code' | 'sign' | 'hunk'>

function coordinates({ side, line, code, sign, hunk }: Anchor): Anchor {
  return { side, line, code, sign, hunk }
}

function groupMatches<T, Key>(items: T[], identify: (item: T) => Key | undefined) {
  const groups = new Map<Key, T[]>()
  for (const item of items) {
    const key = identify(item)
    if (key === undefined) continue
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

/**
 * @param file The file currently displayed by the patch view.
 * @param rows Numbered rows shared with the patch renderer.
 * @param comments The session review model shared across files.
 * @param reply Send one trimmed reply to the owning review thread.
 * @returns File-local annotations, a movable line draft and per-thread reply drafts.
 */
export function useDiffComments(
  file: { path: string },
  rows: ComputedRef<ReturnType<typeof resolvePatchRows>>,
  comments: Ref<DiffComment[]>,
  reply: (comment: DiffComment, text: string) => void
) {
  const draft = ref<{ anchor: Anchor, text: string, id?: string }>()
  const drafts = new Map<string, string>()
  function draftKey(anchor: Anchor, id?: string) {
    return id ?? JSON.stringify([anchor.hunk, anchor.side, anchor.line, anchor.sign, anchor.code])
  }
  const replies = ref<Record<string, string>>({})
  const entries = computed<DiffComment[]>(() => comments.value.filter(comment => comment.path === file.path))
  const lines = computed(() => groupMatches(rows.value.filter(row => row.kind === 'line'), row => row.code))

  function rowFor(anchor: Anchor): PatchLine | undefined {
    const candidates = lines.value.get(anchor.code)
    if (candidates) return candidates[locateAnchor(candidates, anchor)]
  }

  const draftRow = computed(() => draft.value && rowFor(draft.value.anchor))
  const commentsByLine = computed(() => groupMatches<DiffComment, PatchLine>(entries.value, rowFor))

  const actions = {
    open(row: PatchLine, comment?: DiffComment) {
      if (!comment && draftRow.value === row && !draft.value?.text.trim()) {
        actions.cancel()
        return
      }
      const current = draft.value
      const anchor = coordinates(comment ?? row)
      const key = draftKey(anchor, comment?.id)
      if (current) drafts.set(draftKey(current.anchor, current.id), current.text)
      draft.value = { anchor, text: drafts.get(key) ?? comment?.text ?? '', id: comment?.id }
      drafts.delete(key)
    },
    cancel() {
      draft.value = undefined
    },
    remove(id: string) {
      drafts.delete(id)
      comments.value = comments.value.filter(comment => comment.id !== id)
    },
    save() {
      const current = draft.value
      if (!current) return
      const text = current.text.trim()
      if (current.id) {
        if (text) comments.value = comments.value.map(comment => comment.id === current.id ? { ...comment, text } : comment)
        else actions.remove(current.id)
      } else if (text) {
        const anchor = coordinates(draftRow.value ?? current.anchor)
        const id = `${file.path}:${anchor.side}:${anchor.line}:${Date.now()}`
        comments.value = [...comments.value, { id, path: file.path, ...anchor, text }]
      }
      actions.cancel()
    },
    reply(comment: DiffComment) {
      const text = replies.value[comment.id]?.trim()
      if (!text) return
      reply(comment, text)
      replies.value[comment.id] = ''
    }
  }

  watch(() => file.path, () => {
    actions.cancel()
    drafts.clear()
    replies.value = {}
  })

  return { draft, draftRow, replies, commentsByLine, hasComments: computed(() => entries.value.length > 0), actions }
}
