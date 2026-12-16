import { onMounted, onScopeDispose, ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

/**
 * Bind a deletion confirmation and a primary form to one expandable directory.
 * @param directory Prepare access once, read and apply a complete snapshot, and delete confirmed rows.
 * @returns Selection, initial loading state, guarded writes and independent row edits.
 */
export function useDirectoryEditor<Snapshot>(directory: {
  prepare?: () => Promise<void>
  read: () => Promise<Snapshot>
  apply: (snapshot: Snapshot) => void
  destroy: (id: string) => Promise<void>
}) {
  const { error, run } = useSettingsAction()
  const { pending, run: submit } = useSubmissionLock()
  const { confirming, confirmAction } = useActionConfirmation()
  const open = ref<string>('')
  const loading = ref<boolean>(true)
  let revision = 0
  let disposed = false

  async function refresh(prepare?: () => Promise<void>) {
    const current = ++revision
    await run(async () => {
      if (prepare) await prepare()
      if (disposed || current !== revision) return
      const snapshot = await directory.read()
      if (!disposed && current === revision) directory.apply(snapshot)
    })
    if (!disposed && current === revision) loading.value = false
  }

  function select(id: string) {
    confirming.value = ''
    open.value = id
  }

  function toggle(id: string) {
    select(open.value === id ? '' : id)
  }

  async function update(action: () => Promise<unknown>) {
    const accepted = await run(action)
    if (accepted && !disposed) await refresh()
    // A membership change still needs to reach the user list if its own refresh failed.
    return accepted && !disposed
  }

  function save(action: () => Promise<unknown>) {
    return submit(() => update(action))
  }

  function remove(id: string) {
    if (pending.value || open.value !== id || !confirmAction(id)) return
    return save(async () => {
      await directory.destroy(id)
      if (!disposed && open.value === id) select('')
    })
  }

  onMounted(() => refresh(directory.prepare))

  onScopeDispose(() => {
    disposed = true
  })

  return { open, confirming, pending, loading, error, select, toggle, save, remove, update }
}
