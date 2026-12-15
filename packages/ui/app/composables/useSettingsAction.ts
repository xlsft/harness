import { ref } from 'vue'
import { errorText } from '~/lib/error'

/**
 * Bind settings operations to one inline error notice.
 * @returns A local error and a runner that reports success to its caller.
 */
export function useSettingsAction() {
  const error = ref<string>('')
  let revision = 0

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    const current = ++revision
    try {
      await action()
      if (current === revision) error.value = ''
      return true
    } catch (cause) {
      if (current === revision) error.value = errorText(cause)
      return false
    }
  }

  return { error, run }
}
