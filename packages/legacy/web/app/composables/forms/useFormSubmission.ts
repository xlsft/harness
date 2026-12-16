import { readonly, ref } from 'vue'
import { errorText } from '~/lib/error'

/**
 * Serialize submissions for one form while its owner handles results and errors.
 * @returns A read-only pending state and a runner that ignores concurrent attempts.
 */
export function useSubmissionLock() {
  const pending = ref<boolean>(false)

  async function run(operation: () => Promise<unknown>) {
    if (pending.value) return
    pending.value = true
    try {
      await operation()
    } finally {
      pending.value = false
    }
  }

  return { run, pending: readonly(pending) }
}

/**
 * Keep repeated submit events from creating concurrent mutations on the same form.
 * @param action Validate and submit the form's current draft.
 * @returns The submit handler, a runner for alternate actions, their shared lock and the latest error.
 */
export function useFormSubmission(action: () => Promise<void>) {
  const lock = useSubmissionLock()
  const error = ref<string>()

  function run(operation: () => Promise<void>) {
    return lock.run(async () => {
      error.value = undefined
      try {
        await operation()
      } catch (cause) {
        error.value = errorText(cause)
      }
    })
  }

  return { submit: () => run(action), run, pending: lock.pending, error: readonly(error) }
}
