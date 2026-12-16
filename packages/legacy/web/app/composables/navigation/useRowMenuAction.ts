import type { Ref } from 'vue'
import { errorText } from '~/lib/error'
import type { RowMenuItem } from '~/lib/menu'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param open Visibility of a row, sidebar or context menu.
 * @returns A command runner that closes before dispatch and reports failures with the caller's title.
 */
export function useMenuCommand(open: Ref<boolean>) {
  const toast = useToast()

  return async (action: () => unknown, failureTitle: () => string) => {
    open.value = false
    try {
      await action()
    } catch (cause) {
      toast.add({ title: failureTitle(), description: errorText(cause), color: 'error' })
    }
  }
}

/**
 * @param open Visibility controlled by the row or context menu.
 * @param items Resolve current commands so stale actions cannot run on a different target.
 * @returns A runner that closes the menu before invoking a command and reports failures once.
 */
export function useRowMenuAction(open: Ref<boolean>, items: () => (RowMenuItem | null)[]) {
  const run = useMenuCommand(open)
  return async (action: RowMenuItem) => {
    if (action.disabled || !items().includes(action)) return
    await run(() => action.run(), () => tt('Could not {0}', [action.label.replace(/…$/, '').toLowerCase()]))
  }
}
