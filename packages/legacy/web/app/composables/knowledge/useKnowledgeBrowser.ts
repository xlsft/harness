import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { create } from '@bufbuild/protobuf'
import { BrowseKnowledgeResponseSchema, type BrowseKnowledgeResponse, type SearchAllKnowledgeResponse } from '~/gen/harness/agent/v1/trackers_pb'
import { errorText, KnowledgeSourceKind, Scope, type KnowledgeDocument, type KnowledgeSource } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import type { BrowseKnowledgeSourceResponse, SearchKnowledgeResponse } from '~/gen/harness/library/v1/knowledge_pb'
import { useLibraryStore } from '~/stores/library.store'

const KNOWLEDGE_SEARCH_DELAY_MS = 250
const KNOWLEDGE_SEARCH_LIMIT = 12

/**
 * @param error Inline notice for source and directory reads.
 * @returns The current source, directory, search results and navigation actions for this page.
 */
export function useKnowledgeBrowser(error: Ref<string>) {
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const sources = shallowRef<KnowledgeSource[]>([])
  const sourceId = ref<string>('')
  const source = computed(() => sources.value.find(item => item.ref?.id === sourceId.value))
  const isInternal = computed<boolean>(() => source.value?.ref?.kind === KnowledgeSourceKind.INTERNAL)
  const defaultScope = computed<Scope>(() => isInternal.value && source.value?.writable ? source.value.ref?.scope ?? Scope.USER : Scope.USER)
  const canChooseScope = computed<boolean>(() => sources.value.filter(item => item.writable && item.ref?.kind === KnowledgeSourceKind.INTERNAL).length > 1)
  const crumbs = shallowRef<{ id: string, title: string }[]>([])
  const directory = shallowRef<BrowseKnowledgeResponse | BrowseKnowledgeSourceResponse>()
  const search = ref<string>('')
  const results = shallowRef<SearchAllKnowledgeResponse | SearchKnowledgeResponse>()
  const searchError = ref<string>('')
  const sourceRequest = ref<number>(0)
  let navigation = 0

  async function browse(id: string, path: typeof crumbs.value = []) {
    const request = ++navigation
    sourceId.value = id
    crumbs.value = path
    directory.value = undefined
    error.value = ''
    if (!connection.version) return
    if (!id) {
      directory.value = create(BrowseKnowledgeResponseSchema)
      return
    }
    try {
      const page = await (library.serverOnly ? library.browseKnowledgeSource : library.browseKnowledge)({ sourceId: id, parentId: path.at(-1)?.id })
      if (request === navigation) directory.value = page
    } catch (cause) {
      if (request === navigation) error.value = errorText(cause)
    }
  }

  async function loadSources() {
    if (!connection.version) return
    const request = ++sourceRequest.value
    const before = navigation
    try {
      const { sources: next } = await (library.serverOnly ? library.listKnowledgeSources : library.listAllKnowledgeSources)({})
      if (request !== sourceRequest.value) return
      sources.value = next
      if (!source.value) return browse(next[0]?.ref?.id ?? '')
      // Navigation during the source refresh has already requested the visible folder.
      if (before === navigation) await browse(sourceId.value, crumbs.value)
    } catch (cause) {
      if (request === sourceRequest.value) error.value = errorText(cause)
    }
  }

  function openChildren(document: KnowledgeDocument) {
    const id = document.id.split(':').slice(2).join(':')
    return browse(sourceId.value, [...crumbs.value, { id, title: document.title }])
  }

  function openParent(depth: number) {
    return browse(sourceId.value, crumbs.value.slice(0, depth))
  }

  // Writes invalidate search results even when the query itself has not changed.
  watch([search, sourceRequest], ([query], _, invalidate) => {
    searchError.value = ''
    results.value = undefined
    if (!query.trim() || !connection.version) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const response = await (library.serverOnly ? library.searchKnowledge : library.searchAllKnowledge)({ query, limit: KNOWLEDGE_SEARCH_LIMIT })
        if (active) results.value = response
      } catch (cause) {
        if (active) searchError.value = errorText(cause)
      }
    }, KNOWLEDGE_SEARCH_DELAY_MS)
    invalidate(() => {
      active = false
      clearTimeout(timer)
    })
  }, { flush: 'sync' })

  watch(() => connection.version, () => {
    search.value = ''
    sourceRequest.value++
    navigation++
    sources.value = []
    directory.value = undefined
    crumbs.value = []
    error.value = ''
    void loadSources()
  }, { immediate: true, flush: 'sync' })
  onScopeDispose(() => {
    sourceRequest.value++
    navigation++
  })

  return {
    sources, sourceId, source, directory, crumbs, search, results, searchError,
    isInternal, defaultScope, canChooseScope, loadSources, browse, openParent, openChildren
  }
}
