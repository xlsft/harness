import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { visualDocument, type VisualMessage } from '~/lib/visual'
import { newUuid } from '~~/modules/platform/identity'
import type { OpenVisual } from './useVisualPane'

/**
 * @param sessionId Session receiving messages from this frame.
 * @param visual Currently displayed visual and its HTML.
 * @param resize Optional content height handler for inline cards.
 * @returns The iframe ref, themed document, nonce and replay action.
 */
export function useVisualFrame(
  sessionId: () => string,
  visual: () => Pick<OpenVisual, 'id' | 'html'> | undefined,
  resize?: (height: number) => void
) {
  const store = useSessionStore()
  const { theme } = useAppearance()
  const frame = ref<HTMLIFrameElement | null>(null)
  const nonce = ref<string>(newUuid())
  const srcdoc = computed<string>(() => {
    const html = visual()?.html
    return html && theme.value ? visualDocument(html, nonce.value) : ''
  })

  function replay() {
    nonce.value = newUuid()
  }

  function onMessage({ data, source }: MessageEvent<VisualMessage & { harnessVisual?: string }>) {
    if (!source || source !== frame.value?.contentWindow || data?.harnessVisual !== nonce.value) return
    if (typeof data.height === 'number') resize?.(data.height)
    const text = typeof data.send === 'string' && data.send.trim()
    if (text) store.send(sessionId(), `[from visual ${visual()?.id ?? ''}] ${text}`)
  }

  // Retire the previous document before Vue replaces the iframe or its content window.
  watch([sessionId, () => visual()?.id, () => visual()?.html, theme], replay, { flush: 'sync' })
  onMounted(() => window.addEventListener('message', onMessage))
  onBeforeUnmount(() => window.removeEventListener('message', onMessage))
  return { frame, nonce, srcdoc, replay }
}
