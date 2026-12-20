import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { useComposerAttachments } from './useComposerAttachments'
import { useComposerSuggestions } from './useComposerSuggestions'
import type { ComposerFile, ComposerMode } from '~/utils/composer'

/**
 * Coordinate the mounted editor, completion keys and submission guards for both composers.
 * @param source Available input modes, completion source and send state.
 * @param draft Models owned by the session or creation screen.
 * @param submit Hand the current draft to its owner.
 * @returns Field bindings, menu choices, attachment controls and the shared send action.
 */
export function useComposerField(
  source: Parameters<typeof useComposerSuggestions>[0] & { blocked?: boolean, hasMemory?: boolean, hasShell?: boolean, sending?: boolean },
  draft: { text: Ref<string>, mode: Ref<ComposerMode>, files: Ref<ComposerFile[]>, suggestion: Ref<string>, hasContext?: () => boolean },
  submit: () => void
) {
  const { text, mode, files, suggestion } = draft
  const input = ref<HTMLTextAreaElement | null>(null)
  const focused = ref<boolean>(!!source.preset?.focused)
  const { handleKey, ...completion } = useComposerSuggestions(source, { text, mode, suggestion, input, focusEnd })
  const { dragging, previewing, uploading, rejected, ...attachments } = useComposerAttachments(files, mode, focusEnd, source.preset?.drop)
  const hasContent = computed<boolean>(() => completion.hasText.value || !!draft.hasContext?.() || (mode.value === 'normal' && files.value.length > 0))
  const canSend = computed<boolean>(() => hasContent.value && !source.blocked && !source.sending && !uploading.value && !rejected.value)

  function focusEnd() {
    nextTick(() => {
      const el = input.value
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    })
  }

  function send() {
    if (canSend.value) submit()
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.isComposing) return
    const { key, shiftKey } = event
    if (!handleKey(event)) {
      if (key === 'Enter' && !shiftKey) send()
      else if (mode.value !== 'normal' && (key === 'Escape' || (key === 'Backspace' && !text.value))) mode.value = 'normal'
      else return
    }
    event.preventDefault()
    if (key === 'Escape') event.stopPropagation()
  }

  function onInput(event: Event) {
    suggestion.value = ''
    const value = (event.target as HTMLTextAreaElement).value
    const prefix = mode.value === 'normal' && !draft.hasContext?.() && !(event as InputEvent).isComposing
    if (prefix && source.hasMemory && value === '#') mode.value = 'memory'
    else if (prefix && source.hasShell && (value === '$' || value === '!')) mode.value = 'shell'
    else {
      text.value = value
      return
    }
    text.value = ''
  }

  watch(text, () => {
    const field = input.value
    const viewport = field?.parentElement
    if (!field || !viewport || field !== document.activeElement) return
    if (field.selectionStart === field.value.length) viewport.scrollTop = viewport.scrollHeight
  }, { flush: 'post' })
  // Drag targets, recording and offline notices all replace the textarea without remounting the box.
  watch(input, (element, previous) => {
    if (!element) {
      focused.value = false
      return
    }
    if (!previous && focused.value) element.focus()
  }, { flush: 'post' })

  return { input, focused, focusEnd, onInput, onKeydown, send, canSend, hasContent, dragging, previewing, attachments, ...completion }
}
