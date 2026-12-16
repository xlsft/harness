import { nextTick, ref, watch, type Ref } from 'vue'
import type { ComposerFile, ComposerPreset } from '~/utils/composer'
import { quoteLine } from './useQuoteRequests'

/**
 * Bind a message box to its editable draft and context sent by other panes.
 * @param context Only the new-session screen picks up mentions queued before it opened.
 * @param preset Initial text and files for a preview.
 * @returns The box ref, editable models and a caret action for the draft owner.
 */
export function useComposerInput(context: 'new' | 'session', preset?: ComposerPreset) {
  const box = ref<{ focusEnd: () => void } | null>(null)
  const text = ref<string>(preset?.text ?? '')
  const files = ref<ComposerFile[]>(preset?.files ?? [])
  const attach = useState<string[]>('composer-attach', () => [])

  function focusEnd() {
    box.value?.focusEnd()
  }

  watch(attach, (paths) => {
    if (!paths.length) return
    const mentions = paths.map(path => `@${path}`).join(' ')
    const separator = text.value && !text.value.endsWith(' ') ? ' ' : ''
    text.value += `${separator}${mentions} `
    attach.value = []
    nextTick(focusEnd)
  }, { deep: true, immediate: context === 'new' })

  if (context === 'session') useSessionInserts(text, focusEnd)
  return { box, text, files, focusEnd }
}

function useSessionInserts(text: Ref<string>, focusEnd: () => void) {
  const { reply } = useQuoteRequests()
  const appended = useState<string>('composer-append', () => '')

  function appendParagraph(paragraph: string) {
    const before = text.value.trimEnd()
    text.value = before ? `${before}\n\n${paragraph}` : paragraph
    nextTick(focusEnd)
  }

  watch(reply, (selection) => {
    if (!selection) return
    appendParagraph(`> ${quoteLine(selection)}\n\n`)
    reply.value = ''
  })
  watch(appended, (output) => {
    if (!output) return
    appendParagraph(output)
    appended.value = ''
  }, { immediate: true })
}
