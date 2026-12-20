import { watch, type Ref } from 'vue'
import type { ComposerMode } from '~/utils/composer'

const DRAFT_PREFIX = 'harness-draft:'

/**
 * @param draft Current text.
 * @param incoming Text handed back by the queue or editor.
 * @returns Both texts separated by a blank line when neither is empty.
 */
export function mergeDraft(draft: string, incoming: string) {
  return draft && incoming ? [draft, incoming].join('\n\n') : draft || incoming
}

/**
 * Keep a composer's text and mode in this browser under the active session's key.
 * @param id Session displayed in this composer.
 * @param draft Writable fields shared with the message box.
 * @param isPreset Preview screens must leave real drafts untouched.
 */
export function useComposerDraft(
  id: Readonly<Ref<string>>,
  draft: { text: Ref<string>, mode: Ref<ComposerMode> },
  isPreset: () => boolean
) {
  const { text, mode } = draft
  const storage = {
    read(sessionId: string) {
      try {
        const raw = localStorage.getItem(DRAFT_PREFIX + sessionId)
        if (!raw) return
        const saved = JSON.parse(raw) as { text?: string, mode?: ComposerMode } | null
        if (typeof saved?.text === 'string') return saved
      } catch {
        // An unreadable record or disabled storage leaves the in-memory draft usable.
        return
      }
    },
    save(sessionId: string) {
      const key = DRAFT_PREFIX + sessionId
      try {
        if (!text.value && mode.value === 'normal') localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify({ text: text.value, mode: mode.value }))
      } catch {
        // The user can continue composing when storage is unavailable or full.
        return
      }
    }
  }

  // Switch ownership before a pending edit watcher can write into the next session.
  watch(id, (next, previous) => {
    if (isPreset()) return
    if (previous) storage.save(previous)
    const saved = storage.read(next)
    if (!saved && previous === undefined) return
    const incoming = previous === undefined ? text.value : ''
    text.value = mergeDraft(saved?.text ?? '', incoming)
    mode.value = incoming ? 'normal' : saved?.mode ?? 'normal'
    if (incoming) storage.save(next)
  }, { immediate: true, flush: 'sync' })
  watch([text, mode], () => {
    if (!isPreset()) storage.save(id.value)
  })
}
