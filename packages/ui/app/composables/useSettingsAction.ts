import { ref } from 'vue'
import { errorText } from '~/lib/error'

/**
 * Bind settings operations to one inline error notice.
 * @returns A local error and a runner that reports success to its caller.
 */
export function useSettingsAction() {
  const error = ref<string>('')

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action()
      error.value = ''
      return true
    } catch (cause) {
      error.value = errorText(cause)
      return false
    }
  }

  return { error, run }
}
