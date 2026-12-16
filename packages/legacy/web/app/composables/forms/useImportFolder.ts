import { ref, watch, type Ref } from 'vue'
import { useRecentFolders } from '~/composables/environment/useRecentFolders'
import { useFolderPicker } from '~/composables/platform/useFolderPicker'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'
import { isDesktop } from '~~/modules/platform/desktop'

/**
 * Bind typed, recent and native folder choices to the active import preview.
 * @param path Editable folder shared with the project or source scanner.
 * @param scan Request a preview after updating the folder model.
 * @returns Suggestions, selection actions and feedback for the native dialog.
 */
export function useImportFolder(path: Ref<string>, scan: (folder: string) => void) {
  const connection = useConnectionStore()
  const folders = useRecentFolders()
  const error = ref<string>()
  const picker = useFolderPicker(() => path.value, look)

  function reset() {
    picker.cancel()
    error.value = undefined
  }

  function look(choice?: string) {
    reset()
    // A controlled model reflects an emitted update only after its parent renders.
    if (choice !== undefined) path.value = choice
    const folder = (choice ?? path.value).trim()
    if (folder) scan(folder)
  }

  async function browse() {
    error.value = undefined
    try {
      await picker.pick()
    } catch (cause) {
      error.value = errorText(cause)
    }
  }

  watch(() => connection.version, reset, { flush: 'sync' })
  return { folders, error, look, browse, canBrowse: isDesktop() }
}
