import type { Ref } from 'vue'
import { folderMention } from '~/utils/composer'
import { useFolderPicker } from '~/composables/platform/useFolderPicker'

/**
 * Insert a picked directory into a message using the draft's working folder.
 * @param cwd Working directory for the picker and relative mentions.
 * @param text Editable message shared with the input.
 * @param focusEnd Restore the caret after inserting a mention.
 * @returns In-app picker visibility and actions for both picker implementations.
 */
export function useFolderMention(cwd: () => string, text: Ref<string>, focusEnd: () => void) {
  function mentionFolder(path: string | null) {
    if (!path) return
    const separator = text.value && !/\s$/.test(text.value) ? ' ' : ''
    text.value += separator + folderMention(path, cwd())
    focusEnd()
  }

  const { browsing: browsingFolder, pick: chooseFolder } = useFolderPicker(cwd, mentionFolder)
  return { browsingFolder, chooseFolder, mentionFolder }
}
