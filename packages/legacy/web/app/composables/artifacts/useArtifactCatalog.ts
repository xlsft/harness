import { onMounted, onScopeDispose, ref, watch } from 'vue'
import { useArtifactList } from './useArtifactList'
import { ArtifactFilter, ArtifactKind, type Artifact } from '~/lib/library/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'

/**
 * Run one screenshot at a time for the visible catalog, sharing version tickets across filters.
 * @param serverOnly Use the authenticated server thumbnail without local screenshot capture.
 * @param search Current sidebar search.
 * @returns Filter, current list, versioned thumbnails and refresh actions.
 */
export function useArtifactCatalog(serverOnly = false, search = () => '') {
  const connection = useConnectionStore()
  const library = useLibraryStore()
  const filter = ref<ArtifactFilter>(ArtifactFilter.ALL)
  const { items, loaded, error, load, reset } = useArtifactList(() => (serverOnly ? { filter: filter.value, query: search() } : { filter: filter.value }), schedule)
  const urls = ref<Record<string, string | undefined>>({})
  const failures = ref<Set<string>>(new Set())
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
    if (serverOnly) return
    // The catalog can still reference a missing blob. Capture at most once per version.
    const key = `${page.id}:${page.current.number}`
    if (attempted.has(key)) {
      failures.value.add(key)
      return
    }
    queue.push({ id: page.id, version: page.current.number })
    if (capturing !== connection.version) void capture(connection.version)
  }

  function retryPreview(page: Artifact) {
    if (!page.current) return
    const key = `${page.id}:${page.current.number}`
    if (!failures.value.delete(key)) return
    attempted.delete(key)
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
      if (disposed || source !== connection.version) return
      if (href) {
        urls.value[key] = href
        failures.value.delete(key)
      } else failures.value.add(key)
    } catch {
      if (!disposed && source === connection.version) failures.value.add(key)
    } finally {
      if (source === connection.version) pending.delete(key)
    }
  }

  function schedule(list: Artifact[]) {
    queue = []
    for (const page of list) {
      if (page.kind !== ArtifactKind.PAGE || !page.current) continue
      if (serverOnly) {
        if (page.thumbnail) urls.value[`${page.id}:${page.thumbnailVersion}`] = '/api/artifacts/' + encodeURIComponent(page.id) + '/content?thumbnail=1'
        continue
      }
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
          if (disposed || source !== connection.version) return
          if (updated) void ticket(id, version)
          else failures.value.add(key)
        } catch {
          if (!disposed && source === connection.version) failures.value.add(key)
        }
      }
    } finally {
      if (capturing === source) capturing = undefined
    }
  }

  onMounted(load)
  watch([filter, () => connection.version, search], ([, source], [, previous]) => {
    queue = []
    if (source === previous) return load()
    attempted.clear()
    failures.value.clear()
    pending.clear()
    urls.value = {}
    return reset()
  })
  onScopeDispose(() => {
    disposed = true
    queue = []
  })

  function canRetryPreview(page: Artifact) {
    return !!page.current && failures.value.has(`${page.id}:${page.current.number}`)
  }

  return { items, loaded, error, filter, thumbnail, discardThumbnail, canRetryPreview, retryPreview, load }
}
