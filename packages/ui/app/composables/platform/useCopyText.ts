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
