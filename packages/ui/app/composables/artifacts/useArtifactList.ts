import { onScopeDispose, ref } from 'vue'
import { errorText, type Artifact, type LibraryApi } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'

/**
 * @param query Read the current catalog filter or session scope.
 * @param accept Start previews or select a single artifact after accepting a response.
 * @returns An independent list with refresh and scope reset operations.
 */
export function useArtifactList(query: () => Parameters<LibraryApi['listArtifacts']>[0], accept: (list: Artifact[]) => void) {
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const items = ref<Artifact[]>([])
  const loaded = ref<boolean>(false)
  const error = ref<string>('')
  let revision = 0
  onScopeDispose(() => {
    revision++
  })

  async function load() {
    const request = ++revision
    const version = connection.version
    if (!version) return
    const current = () => request === revision && version === connection.version
    try {
      const list = await library.listArtifacts(query())
      if (!current()) return
      items.value = list
      error.value = ''
      accept(list)
    } catch (cause) {
      if (current()) error.value = errorText(cause)
    } finally {
      if (current()) loaded.value = true
    }
  }

  function reset() {
    items.value = []
    loaded.value = false
    return load()
  }

  return { items, loaded, error, load, reset }
}
