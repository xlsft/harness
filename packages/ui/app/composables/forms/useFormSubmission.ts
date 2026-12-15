import { readonly, ref } from 'vue'
import { errorText } from '~/lib/error'

/**
 * Keep repeated submit events from creating concurrent mutations on the same form.
 * @param action Validate and submit the form's current draft.
 * @returns The submit handler, a runner for alternate actions, their shared lock and the latest error.
 */
export function useFormSubmission(action: () => Promise<void>) {
  const pending = ref<boolean>(false)
  const error = ref<string>()

  async function run(operation: () => Promise<void>) {
    if (pending.value) return
    pending.value = true
    error.value = undefined
    try {
      await operation()
    } catch (cause) {
      error.value = errorText(cause)
    } finally {
      pending.value = false
    }
  }

  return { submit: () => run(action), run, pending: readonly(pending), error: readonly(error) }
}
