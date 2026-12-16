import { onScopeDispose, ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

/**
 * Bind a deletion confirmation and a primary form to one expandable directory.
 * @param load Reload the rows after an accepted change.
 * @param destroy Delete a confirmed row using the directory's own policy.
 * @returns Selection, guarded save and removal, and a refresh cycle for independent row edits.
 */
export function useDirectoryEditor(load: () => Promise<void>, destroy: (id: string) => Promise<void>) {
  const { error, run } = useSettingsAction()
  const { pending, run: submit } = useSubmissionLock()
  const { confirming, confirmAction } = useActionConfirmation()
  const open = ref<string>('')
  let disposed = false

  function select(id: string) {
    confirming.value = ''
    open.value = id
  }

  function toggle(id: string) {
    select(open.value === id ? '' : id)
  }

  async function update(action: () => Promise<unknown>) {
    const accepted = await run(action)
    if (accepted && !disposed) await run(load)
    // A membership change still needs to reach the user list if its own refresh failed.
    return accepted && !disposed
  }

  function save(action: () => Promise<unknown>) {
    return submit(() => update(action))
  }

  function remove(id: string) {
    if (pending.value || open.value !== id || !confirmAction(id)) return
    return save(async () => {
      await destroy(id)
      if (open.value === id) select('')
    })
  }

  onScopeDispose(() => {
    disposed = true
  })

  return { open, confirming, pending, error, select, toggle, save, remove, update, refresh: () => run(load) }
}
