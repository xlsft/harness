import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { useExtensionFilters } from './useExtensionFilters'
import { errorText } from '~/lib/error'
import type { ExtensionType, ExtensionView } from '~/lib/extensions/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useExtensionsStore } from '~/stores/extensions.store'

const EXTENSION_SEARCH_DELAY_MS = 250

/**
 * @param type Extension tab selected by the route.
 * @param view Installed or discoverable extensions.
 * @param cwd Project used for local permissions and catalog reads.
 * @param serverOnly Skip device discovery for the hosted catalog.
 * @param scoped Whether to limit catalog requests to the current kind.
 * @returns Filtered rows, active discovery results, scoped notices and refresh actions.
 */
export function useExtensionCatalog(type: Ref<ExtensionType>, view: Ref<ExtensionView>, cwd: Ref<string>, scoped?: Ref<boolean>, serverOnly = false) {
  const connection = useConnectionStore()
  const store = useExtensionsStore()
  const controls = useExtensionFilters(type, view, scoped)
  const { discoverOptions, query } = controls
  const context = computed(() => ({ version: connection.version, type: type.value, view: view.value, folder: cwd.value }))
  const term = computed<string>(() => discoverOptions.value || view.value === 'catalog' ? query.value : '')
  const loading = ref<boolean>(false)
  const error = ref<string>('')
  const note = ref<string>('')
  const folders = shallowRef<string[]>([])
  const visible = ref<boolean>(false)
  const discover = computed(() => visible.value ? store.discover : undefined)
  let revision = 0
  let refreshing: number | undefined
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function capture() {
    const request = revision
    const scope = context.value
    return () => !disposed && request === revision && scope === context.value
  }

  async function load({ refresh, quiet = false, searchOnly = false }: { refresh?: boolean, quiet?: boolean, searchOnly?: boolean } = {}) {
    clearTimeout(timer)
    if (serverOnly || disposed || !connection.version || (refresh && refreshing === revision)) return
    revision++
    refreshing = refresh ? revision : undefined
    const current = capture()
    if (!quiet) loading.value = true
    const options = discoverOptions.value
    try {
      if (view.value === 'catalog' || view.value === 'added') {
        await store.loadCatalog(cwd.value, term.value, view.value === 'added', refresh, searchOnly, options)
      } else await store.load(type.value, cwd.value, options ? { ...options, query: term.value, refresh } : undefined)
      if (!current()) return
      visible.value = true
      error.value = ''
    } catch (cause) {
      if (current()) error.value = errorText(cause)
    } finally {
      if (current()) {
        loading.value = false
        refreshing = undefined
      }
    }
  }

  // Batch route changes with the control reset. Only typing on its own waits.
  watch([context, discoverOptions, term], ([scope, options], [previous, oldOptions]) => {
    clearTimeout(timer)
    if (serverOnly) return
    if (view.value === 'catalog') store.invalidateListings()
    visible.value = false
    error.value = ''
    loading.value = !!scope.version
    if (scope !== previous) {
      note.value = ''
      if (previous && scope.folder !== previous.folder) store.clear()
      return load()
    }
    if (options !== oldOptions) return load({ quiet: true })
    revision++
    timer = setTimeout(() => load({ quiet: true, searchOnly: true }), EXTENSION_SEARCH_DELAY_MS)
  }, { immediate: true })

  watch(() => connection.version, async (version, _, invalidate) => {
    folders.value = []
    if (serverOnly || !version) return
    let active = true
    invalidate(() => {
      active = false
    })
    try {
      const paths = await store.listFolders()
      if (active) folders.value = paths
    } catch {
      // The manual path field is available without recent folders.
    }
  }, { immediate: true })

  onScopeDispose(() => {
    disposed = true
    clearTimeout(timer)
    if (!serverOnly) store.clear()
  })

  async function quietly(action: () => Promise<unknown>, done = '') {
    const scope = context.value
    note.value = ''
    let failure: string | undefined
    try {
      const result = await action()
      if (!disposed && scope === context.value) note.value = done || (typeof result === 'string' ? result : '')
    } catch (cause) {
      failure = errorText(cause)
    }
    if (disposed || scope !== context.value) return false
    // A failed mutation can still have changed the catalog. Preserve its own failure notice.
    const pending = load({ quiet: true })
    const current = capture()
    await pending
    if (current() && failure) error.value = failure
    return current() && failure === undefined
  }

  return { ...controls, folders, discover, loading, error, note, capture, load, quietly }
}
