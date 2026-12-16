import { nextTick, ref, watch } from 'vue'
import { useComposerInput } from '~/composables/composer/useComposerInput'
import type { LinkDraft } from '~/lib/deeplink'

/**
 * Collect an unsent first message from editor mentions, artifact presets and deep links.
 * @param draft Current route's draft query value.
 * @returns The message box models, dismissible link notice and action to consume a pending link after loading.
 */
export function useSessionPrompt(draft: () => unknown) {
  const input = useComposerInput('new')
  const { text, focusEnd } = input
  const linkDraft = useLinkDraft()
  const fromLink = ref<Pick<LinkDraft, 'folderDropped'> | null>(null)

  function mergePrompt(prompt: string) {
    text.value = text.value.trim() && text.value !== prompt ? `${text.value}\n\n${prompt}` : prompt
  }

  function takeLinkDraft() {
    const link = linkDraft.value
    if (!link) return
    linkDraft.value = null
    if (link.prompt) mergePrompt(link.prompt)
    fromLink.value = { folderDropped: link.folderDropped }
    focusEnd()
  }

  watch(linkDraft, takeLinkDraft)
  watch(draft, (prompt) => {
    if (typeof prompt !== 'string' || !prompt) return
    mergePrompt(prompt)
    nextTick(focusEnd)
  }, { immediate: true })

  return { ...input, fromLink, takeLinkDraft }
}
