import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { errorText, type KnowledgeDocument, type KnowledgeSource, type LibraryApi } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'

const KNOWLEDGE_SEARCH_DELAY_MS = 250

/**
 * @param error Inline notice shared with the document editor.
 * @returns The current source, directory, search results and navigation actions for this page.
 */
export function useKnowledgeBrowser(error: Ref<string>) {
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const sources = shallowRef<KnowledgeSource[]>([])
  const sourceId = ref<string>('')
  const source = computed(() => sources.value.find(item => item.ref?.id === sourceId.value))
  const crumbs = shallowRef<{ id: string, title: string }[]>([])
  const directory = shallowRef<Awaited<ReturnType<LibraryApi['browseSource']>>>()
  const search = ref<string>('')
  const results = shallowRef<Awaited<ReturnType<LibraryApi['searchKnowledge']>>>()
  let sourceRequest = 0
  let navigation = 0

  async function browse(id: string, path: typeof crumbs.value = []) {
    const request = ++navigation
    sourceId.value = id
    crumbs.value = path
    directory.value = undefined
    error.value = ''
    if (!connection.version) return
    if (!id) {
      directory.value = { documents: [], hasMore: false }
      return
    }
    try {
      const page = await library.browseSource(id, path.at(-1)?.id ?? '')
      if (request === navigation) directory.value = page
    } catch (cause) {
      if (request === navigation) error.value = errorText(cause)
    }
  }

  async function loadSources() {
    if (!connection.version) return
    const request = ++sourceRequest
    const before = navigation
    try {
      const next = await library.listSources()
      if (request !== sourceRequest) return
      sources.value = next
      if (!source.value) return browse(next[0]?.ref?.id ?? '')
      // Navigation during the source refresh has already requested the visible folder.
      if (before === navigation) await browse(sourceId.value, crumbs.value)
    } catch (cause) {
      if (request === sourceRequest) error.value = errorText(cause)
    }
  }

  function openChildren(document: KnowledgeDocument) {
    const id = document.id.split(':').slice(2).join(':')
    return browse(sourceId.value, [...crumbs.value, { id, title: document.title }])
  }

  watch(search, (query, _, invalidate) => {
    results.value = undefined
    if (!query.trim() || !connection.version) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const response = await library.searchKnowledge(query)
        if (active) results.value = response
      } catch (cause) {
        if (active) error.value = errorText(cause)
      }
    }, KNOWLEDGE_SEARCH_DELAY_MS)
    invalidate(() => {
      active = false
      clearTimeout(timer)
    })
  }, { flush: 'sync' })

  watch(() => connection.version, () => {
    sourceRequest++
    navigation++
    sources.value = []
    directory.value = undefined
    crumbs.value = []
    search.value = ''
    error.value = ''
    void loadSources()
  }, { immediate: true, flush: 'sync' })
  onScopeDispose(() => {
    sourceRequest++
    navigation++
  })

  return { sources, sourceId, source, directory, crumbs, search, results, loadSources, browse, openChildren }
}
