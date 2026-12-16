import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { useArtifactList } from './useArtifactList'
import { ArtifactFilter, ArtifactKind, type Artifact } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'

/**
 * Run one screenshot at a time for the visible catalog, sharing version tickets across filters.
 * @returns Filter, current list, versioned thumbnails and viewer selection actions.
 */
export function useArtifactCatalog() {
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const route = useRoute()
  const router = useRouter()
  const filter = ref<ArtifactFilter>(ArtifactFilter.ALL)
  const selected = computed<string>(() => typeof route.query.id === 'string' ? route.query.id : '')
  const { items, loaded, error, load, reset } = useArtifactList(() => ({ filter: filter.value }), schedule)
  const urls = ref<Record<string, string | undefined>>({})
  const pending = new Set<string>()
  const attempted = new Set<string>()
  let queue: { id: string, version: number }[] = []
  let capturing: number | undefined
  let disposed = false

  function thumbnail(page: Artifact) {
    if (page.kind !== ArtifactKind.PAGE || !page.current) return
    return urls.value[`${page.id}:${page.current.number}`] ?? urls.value[`${page.id}:${page.thumbnailVersion}`]
  }

  function discardThumbnail(page: Artifact, event: Event) {
    const image = event.currentTarget
    if (!(image instanceof HTMLImageElement)) return
    const src = image.getAttribute('src')
    if (!page.current || !src || src !== thumbnail(page)) return
    for (const version of [page.current.number, page.thumbnailVersion]) {
      const key = `${page.id}:${version}`
      if (urls.value[key] === src) urls.value[key] = undefined
    }
    // The catalog can still reference a missing blob. Capture at most once per version.
    if (attempted.has(`${page.id}:${page.current.number}`)) return
    queue.push({ id: page.id, version: page.current.number })
    if (capturing !== connection.version) void capture(connection.version)
  }

  async function ticket(id: string, version: number) {
    const key = `${id}:${version}`
    if (pending.has(key) || urls.value[key]) return
    const source = connection.version
    pending.add(key)
    try {
      const href = await library.artifactUrl(id, { thumbnail: true })
      if (!disposed && source === connection.version && href) urls.value[key] = href
    } catch {
      // Keep the icon until another catalog read can request a ticket.
    } finally {
      if (source === connection.version) pending.delete(key)
    }
  }

  function schedule(list: Artifact[]) {
    queue = []
    for (const page of list) {
      if (page.kind !== ArtifactKind.PAGE || !page.current) continue
      if (page.thumbnail) void ticket(page.id, page.thumbnailVersion)
      if (page.thumbnailVersion !== page.current.number) queue.push({ id: page.id, version: page.current.number })
    }
    if (capturing !== connection.version) void capture(connection.version)
  }

  async function capture(source: number) {
    capturing = source
    try {
      while (queue.length && source === connection.version) {
        const { id, version } = queue.shift()!
        const key = `${id}:${version}`
        if (attempted.has(key)) continue
        attempted.add(key)
        try {
          const updated = await library.capturePreview(id, version)
          // A filter or edit can replace the row while its screenshot is in flight.
          if (!disposed && source === connection.version && updated) void ticket(id, version)
        } catch {
          // A browser is optional. Leave the existing thumbnail or icon visible.
        }
      }
    } finally {
      if (capturing === source) capturing = undefined
    }
  }

  function close() {
    void router.replace({ query: { ...route.query, id: undefined } })
  }

  function deleted() {
    close()
    return load()
  }

  onMounted(load)
  watch([filter, () => connection.version], ([, source], [, previous]) => {
    queue = []
    if (source === previous) return load()
    attempted.clear()
    pending.clear()
    urls.value = {}
    return reset()
  })
  onScopeDispose(() => {
    disposed = true
    queue = []
  })

  return { items, loaded, error, filter, thumbnail, discardThumbnail, selected, load, close, deleted }
}
