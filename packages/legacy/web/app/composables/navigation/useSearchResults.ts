import type { TranscriptHit } from '~/lib/library/types'
import type { SessionMetadata } from '~/gen/harness/sync/v1/sync_pb'
import { reactive, shallowRef, watch, type Ref } from 'vue'
import { errorText } from '~/lib/error'
import type { SearchKind } from '~/lib/search'
import { useConnectionStore } from '~/stores/connection.store'
import { useSearchStore } from '~/stores/search.store'

const SEARCH_DELAY_MS = 200
const SEARCH_SCOPE_LIMIT = 50

/**
 * @param open Whether the global search modal is visible.
 * @param text Trimmed query without a context prefix.
 * @param kind Active scope after applying the prefix.
 * @param folderSession Current local session ID, absent for remote or missing sessions.
 * @returns Independent search results scoped to their connection and, for files, session.
 */
export function useSearchResults(open: Ref<boolean>, text: Ref<string>, kind: Ref<SearchKind>, folderSession: () => string | undefined) {
  const connection = useConnectionStore()
  const search = useSearchStore()

  const failures = reactive<Partial<Record<SearchKind, { message: string, retry: () => void }>>>({})

  function group<T>(scope: 'sessions' | 'artifacts' | 'code', previewLimit: number, read: (query: string, limit: number, id: string) => Promise<T[]>) {
    const results = shallowRef<T[]>([])
    const files = scope === 'code'
    const session = files ? folderSession : () => ''
    watch([text, kind, open, () => connection.version, session], ([query, tab, visible, version, id], _, cleanup) => {
      failures[scope] = undefined
      results.value = []
      const minimum = tab === 'artifacts' ? 0 : files ? 1 : 2
      if (!visible || !version || (files && !id) || (tab !== 'all' && tab !== scope) || query.length < minimum) return
      let active = true
      async function load() {
        try {
          const rows = await read(query, tab === scope ? SEARCH_SCOPE_LIMIT : previewLimit, id ?? '')
          if (active) results.value = rows
        } catch (cause) {
          if (!active) return
          failures[scope] = {
            message: errorText(cause),
            retry() {
              if (!active || !failures[scope]) return
              failures[scope] = undefined
              void load()
            }
          }
        }
      }
      const timer = files ? undefined : setTimeout(load, SEARCH_DELAY_MS)
      cleanup(() => {
        active = false
        clearTimeout(timer)
      })
      if (files) void load()
    }, { immediate: true })
    return results
  }

  return {
    failures,
    scopeLimit: SEARCH_SCOPE_LIMIT,
    files: group('code', 6, (query, limit, id) => search.findFiles(id, query, limit)),
    transcripts: group<TranscriptHit | SessionMetadata>('sessions', 8, (query, limit) => search.findTranscripts(query, limit)),
    artifacts: group('artifacts', 4, (query, limit) => search.findArtifacts(query, limit))
  }
}
