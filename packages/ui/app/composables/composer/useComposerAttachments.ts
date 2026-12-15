import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue'
import { clipboardFiles } from '~/lib/session/attachments'
import { composerFile, type ComposerFile, type ComposerMode } from '~/utils/composer'

/**
 * Manage attachments and their browser resources for one message box.
 * @param files Draft owned by the session or new-session form.
 * @param mode Only normal messages accept pasted files.
 * @param restoreFocus Return to the draft after closing the preview.
 * @param initialDrop Number of files shown by a drop-target preview.
 * @returns File commands, drag and preview state, thumbnail URLs and send constraints.
 */
export function useComposerAttachments(
  files: Ref<ComposerFile[]>,
  mode: Readonly<Ref<ComposerMode>>,
  restoreFocus: () => void,
  initialDrop = 0
) {
  const dragging = shallowRef<number>(initialDrop)
  const previewing = shallowRef<ComposerFile>()
  const thumbnails = shallowRef<Map<File, string>>(new Map())

  function append(list: ArrayLike<File> | null | undefined) {
    if (list) files.value = [...files.value, ...Array.from(list, composerFile)]
  }

  const methods = {
    thumbnail(item: ComposerFile) {
      if (item.file) return thumbnails.value.get(item.file)
    },
    pick(event: Event) {
      const input = event.target as HTMLInputElement
      append(input.files)
      // Selecting the same file after removing it must fire change again.
      input.value = ''
    },
    paste(event: ClipboardEvent) {
      if (mode.value !== 'normal' || !event.clipboardData) return
      const pasted = clipboardFiles(event.clipboardData)
      if (!pasted.length) return
      event.preventDefault()
      append(pasted)
    },
    drop(event: DragEvent) {
      dragging.value = 0
      append(event.dataTransfer?.files)
    },
    remove(index: number) {
      files.value = files.value.filter((_, at) => at !== index)
    },
    closePreview(edit?: File) {
      const open = previewing.value
      previewing.value = undefined
      if (open && edit) files.value = files.value.map(item => item === open ? composerFile(edit) : item)
      restoreFocus()
    }
  }

  const uploading = computed<boolean>(() => files.value.some(file => file.progress !== undefined && file.progress < 100))
  const rejected = computed<boolean>(() => files.value.some(file => !!file.error))

  // Several attachment rows may refer to the same File. Release the URL only after the last row leaves.
  watch(files, (items) => {
    const next = new Map<File, string>()
    for (const { file } of items) {
      if (file && !next.has(file)) next.set(file, thumbnails.value.get(file) ?? URL.createObjectURL(file))
    }
    for (const [file, url] of thumbnails.value) {
      if (!next.has(file)) URL.revokeObjectURL(url)
    }
    thumbnails.value = next
  }, { immediate: true })
  onScopeDispose(() => thumbnails.value.forEach(url => URL.revokeObjectURL(url)))

  return { dragging, previewing, uploading, rejected, ...methods }
}
