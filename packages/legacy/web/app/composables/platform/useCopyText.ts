import { ref, watch } from 'vue'
import type { ToastProps } from '@nuxt/ui'

/**
 * Copy text without exposing clipboard contents in failure notifications.
 * @param successStyle Optional color for successful notifications only.
 * @returns A copy action with an optional success message.
 */
export function useCopyText(successStyle: Pick<ToastProps, 'color'> = {}) {
  const toast = useToast()

  return async (text: string, success?: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      toast.add({
        title: tt('Could not copy'),
        description: tt('The clipboard is not available here.'),
        color: 'error'
      })
      return false
    }
    if (success) toast.add({ ...successStyle, title: success })
    return true
  }
}

/**
 * @param durationMs How long this control confirms a successful write.
 * @returns A copy action and feedback scoped to the latest attempt and the owning view.
 */
export function useCopyFeedback(durationMs: number) {
  const copyText = useCopyText()
  const copied = ref<boolean>(false)
  let revision = 0
  watch(copied, (shown, _, onCleanup) => {
    if (!shown) return
    const timer = setTimeout(() => (copied.value = false), durationMs)
    onCleanup(() => clearTimeout(timer))
  }, { flush: 'sync' })

  async function copy(text: string) {
    const attempt = ++revision
    copied.value = false
    const ok = await copyText(text)
    if (attempt === revision) copied.value = ok
  }

  return { copied, copy }
}
