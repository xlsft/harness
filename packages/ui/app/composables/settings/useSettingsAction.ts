import { ref } from 'vue'
import { errorText } from '~/lib/error'

/**
 * Bind settings operations to one inline error notice.
 * @param refresh Complete each successful action by refreshing dependent data before reporting success.
 * @returns A local error and a runner that reports success to its caller.
 */
export function useSettingsAction(refresh?: () => Promise<void>) {
  const error = ref<string>('')
  let revision = 0

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    const current = ++revision
    try {
      await action()
      if (refresh) await refresh()
      if (current === revision) error.value = ''
      return true
    } catch (cause) {
      if (current === revision) error.value = errorText(cause)
      return false
    }
  }

  return { error, run }
}
