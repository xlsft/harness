import { readonly, shallowRef, watch, type WatchSource } from 'vue'
import { errorText } from '~/lib/error'
import type { FolderView } from '~/lib/remote/types'

/**
 * Read recent folders for the selected machine, discarding superseded responses.
 * @param hostId Current host or an empty value when no machine can be queried.
 * @returns A read-only listing and its loading or failure state. The form owns selection.
 */
export function useRemoteFolders(hostId: WatchSource<string | undefined>) {
  const remote = useRemoteStore()
  const listing = shallowRef<{ folders: FolderView[], loading?: boolean, error?: string }>({ folders: [] })

  watch(hostId, async (id, _, onCleanup) => {
    if (!id) {
      listing.value = { folders: [] }
      return
    }
    let active = true
    onCleanup(() => {
      active = false
    })
    listing.value = { folders: [], loading: true }
    try {
      const folders = await remote.folders(id)
      if (active) listing.value = { folders }
    } catch (e) {
      if (active) listing.value = { folders: [], error: errorText(e) }
    }
  }, { immediate: true, flush: 'sync' })

  return readonly(listing)
}
