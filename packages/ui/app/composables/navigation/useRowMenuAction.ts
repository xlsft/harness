import type { Ref } from 'vue'
import { errorText } from '~/lib/error'
import type { RowMenuItem } from '~/lib/menu'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param open Visibility controlled by the row or context menu.
 * @param items Resolve current commands so stale actions cannot run on a different target.
 * @returns A runner that closes the menu before invoking a command and reports failures once.
 */
export function useRowMenuAction(open: Ref<boolean>, items: () => (RowMenuItem | null)[]) {
  const toast = useToast()

  return async (action: RowMenuItem) => {
    if (action.disabled || !items().includes(action)) return
    open.value = false
    try {
      await action.run()
    } catch (cause) {
      const label = action.label.replace(/…$/, '').toLowerCase()
      toast.add({ title: tt('Could not {0}', [label]), description: errorText(cause), color: 'error' })
    }
  }
}
