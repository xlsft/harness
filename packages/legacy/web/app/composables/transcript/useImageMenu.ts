import { onScopeDispose, shallowRef } from 'vue'
import type { Item } from '~/lib/context'
import { useDraftImagesStore } from '~/stores/draftImages.store'
import { useImageViewer } from '~/composables/navigation/useImageViewer'
import type { useImageActions } from './useImageActions'

/**
 * @param images Raster reader shared with clipboard and download actions.
 * @returns Gallery and annotation actions that never edit the original image.
 */
export function useImageMenu(images: ReturnType<typeof useImageActions>) {
  const viewer = useImageViewer()
  const drafts = useDraftImagesStore()
  const toast = useToast()
  const state = shallowRef<{ file: File, url: string, add: (file: File) => boolean }>()
  let active = true
  const methods = {
    close() {
      if (state.value) URL.revokeObjectURL(state.value.url)
      state.value = undefined
    },
    save(file: File) {
      if (state.value?.add(file)) methods.close()
    },
    items(session: string, source: string, name: string, inline?: boolean) {
      const items: Item[] = []
      if (!inline) items.push({ label: tt('Open image'), icon: 'full', run: () => viewer.open(source) })
      const add = drafts.resolve(session)
      if (!add) return items
      async function prepare(edit: boolean) {
        const file = await images.file(source, name)
        if (!active || !add) return
        if (edit) {
          methods.close()
          state.value = { file, url: URL.createObjectURL(file), add }
          return
        }
        if (add(file)) {
          if (inline) viewer.close()
          toast.add({ title: tt('Image added to prompt') })
        }
      }
      items.push(
        { label: tt('Add to prompt'), icon: 'attach', divider: true, run: () => prepare(false) },
        { label: tt('Annotate image'), icon: 'brush', run: () => prepare(true) }
      )
      return items
    }
  }
  onScopeDispose(() => {
    active = false
    methods.close()
  })
  return { state, ...methods }
}
