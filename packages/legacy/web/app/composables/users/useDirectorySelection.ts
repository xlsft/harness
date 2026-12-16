import { ref } from 'vue'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'

/**
 * Keep one row open and expire destructive actions when the selection changes.
 * @returns The expanded ID, selection methods and a confirmation shared by the row's actions.
 */
export function useDirectorySelection() {
  const open = ref<string>('')
  const { confirming, confirmAction } = useActionConfirmation()

  function select(id: string) {
    confirming.value = ''
    open.value = id
  }

  function toggle(id: string) {
    select(open.value === id ? '' : id)
  }

  return { open, confirming, confirmAction, select, toggle }
}
