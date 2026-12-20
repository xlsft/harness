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
  let revision = 0
  const methods = {
    async edit(source: string, name: string, add: (file: File) => boolean) {
      const request = ++revision
      try {
        const file = await images.file(source, name)
        if (request !== revision) return
        const url = URL.createObjectURL(file)
        methods.close()
        state.value = { file, url, add }
        return true
      } catch {
        if (request === revision) toast.add({ title: tt('Could not complete this action'), color: 'error' })
      }
    },
    close() {
      revision++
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
      async function attach() {
        const request = revision
        const file = await images.file(source, name)
        if (request !== revision || !add) return
        if (add(file)) {
          if (inline) viewer.close()
          toast.add({ title: tt('Image added to prompt') })
        }
      }
      items.push(
        { label: tt('Add to prompt'), icon: 'attach', divider: true, run: attach },
        { label: tt('Annotate image'), icon: 'brush', run: () => methods.edit(source, name, add) }
      )
      return items
    }
  }
  onScopeDispose(methods.close)
  return { state, ...methods }
}
