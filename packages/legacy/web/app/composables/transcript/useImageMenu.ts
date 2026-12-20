import { onScopeDispose } from 'vue'
import type { Item } from '~/lib/context'
import { useDraftImagesStore } from '~/stores/draftImages.store'
import { useImageViewer } from '~/composables/navigation/useImageViewer'
import type { useImageActions } from './useImageActions'

/**
 * @param images Raster reader shared with clipboard and download actions.
 * @returns Viewing and attaching a copy of a transcript image.
 */
export function useImageMenu(images: ReturnType<typeof useImageActions>) {
  const viewer = useImageViewer()
  const drafts = useDraftImagesStore()
  const toast = useToast()
  let active = true
  onScopeDispose(() => {
    active = false
  })
  return {
    items(session: string, source: string, name: string, inline?: boolean) {
      const items: Item[] = []
      if (!inline) items.push({ label: tt('Open image'), icon: 'full', run: () => viewer.open(source) })
      const add = drafts.resolve(session)
      if (!add) return items
      items.push({
        label: tt('Add to prompt'), icon: 'attach', divider: true,
        async run() {
          const file = await images.file(source, name)
          if (!active || !add(file)) return
          if (inline) viewer.close()
          toast.add({ title: tt('Image added to prompt') })
        }
      })
      return items
    }
  }
}
