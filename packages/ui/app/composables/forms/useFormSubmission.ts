import { readonly, ref } from 'vue'
import { errorText } from '~/lib/error'

/**
 * Keep repeated submit events from creating concurrent mutations on the same form.
 * @param action Validate and submit the form's current draft.
 * @returns A submit handler, pending state and the last failure until the next attempt.
 */
export function useFormSubmission(action: () => Promise<void>) {
  const pending = ref<boolean>(false)
  const error = ref<string>()

  async function submit() {
    if (pending.value) return
    pending.value = true
    error.value = undefined
    try {
      await action()
    } catch (cause) {
      error.value = errorText(cause)
    } finally {
      pending.value = false
    }
  }

  return { submit, pending: readonly(pending), error: readonly(error) }
}
