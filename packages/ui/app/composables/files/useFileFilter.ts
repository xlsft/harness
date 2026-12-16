import { computed, ref, watch, type Ref } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useFilesStore } from '~/stores/files.store'
import type { SessionState } from '~/lib/session/types'
import type { FileEntry, FileRoot } from '~/lib/files/types'
import { absolutePath, filterPaths, type FilterHit } from '~/lib/files/tree'

/**
 * Merges local tree matches with suggestions from the current session.
 * @param session Session that owns the query.
 * @param roots Visible workspace directories.
 * @param listings Loaded directory contents.
 * @returns Filter text, search progress and ranked matches.
 */
export function useFileFilter(session: () => SessionState, roots: Ref<FileRoot[]>, listings: Ref<Record<string, FileEntry[]>>) {
  const workspace = useFilesStore()
  const connection = useConnectionStore()
  const query = ref<string>('')
  const suggestions = ref<string[]>([])
  const searching = ref<boolean>(false)
  const hits = computed<FilterHit[]>(() => {
    const text = query.value.trim()
    if (!text) return []
    const loaded = Object.values(listings.value).flat().filter(entry => !entry.deleted).map(entry => ({ path: entry.path, dir: entry.kind === 'dir' }))
    return filterPaths(text, [...loaded, ...suggestions.value.map(path => ({ path }))], roots.value, 200)
  })

  watch([query, () => session().meta.id, () => session().meta.remote, () => connection.version], ([text, id, remote, version], _, cleanup) => {
    suggestions.value = []
    searching.value = false
    if (!text.trim() || !version || remote) return
    let active = true
    const timer = setTimeout(async () => {
      searching.value = true
      try {
        const { paths } = await workspace.suggestFiles({ sessionId: id, query: text.trim(), limit: 100 })
        if (!active) return
        const cwd = roots.value[0]?.path ?? session().meta.cwd
        suggestions.value = paths.map(path => path.endsWith('/') ? `${absolutePath(path, cwd)}/` : absolutePath(path, cwd))
      } catch {
        if (active) suggestions.value = []
      } finally {
        if (active) searching.value = false
      }
    }, 150)
    cleanup(() => {
      active = false
      clearTimeout(timer)
    })
  })
  return { query, searching, hits }
}
