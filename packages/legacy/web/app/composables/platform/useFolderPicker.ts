import { onScopeDispose, ref, watch } from 'vue'
import { isDesktop, pickFolder } from '~~/modules/platform/desktop'

/**
 * Bind one folder dialog to the path and lifetime of its caller.
 * @param directory Initial directory for a native dialog. A change retires an outstanding choice.
 * @param select Apply a current native choice to the owning draft.
 * @param manual Open a custom browser fallback instead of the in-app directory picker.
 * @param remote Browse through the connected agent even on desktop.
 * @returns Browser visibility, explicit cancellation and a picker reporting whether a path was applied.
 */
export function useFolderPicker(directory: () => string | undefined, select: (path: string) => void, manual?: () => void, remote = false) {
  const browsing = ref<boolean>(false)
  let active: symbol | undefined

  function cancel() {
    active = undefined
    browsing.value = false
  }

  async function pick(): Promise<boolean> {
    if (active || browsing.value) return false
    if (remote || !isDesktop()) {
      if (manual) manual()
      else browsing.value = true
      return false
    }

    const request = Symbol()
    active = request
    let path: string | null
    try {
      path = await pickFolder(directory())
      if (active !== request || !path) return false
    } catch (error) {
      if (active !== request) return false
      throw error
    } finally {
      if (active === request) active = undefined
    }
    select(path)
    return true
  }

  watch(directory, cancel, { flush: 'sync' })
  onScopeDispose(cancel, true)

  return { browsing, pick, cancel }
}
