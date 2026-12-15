import { onScopeDispose, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'

const AUDIT_FILTER_DELAY_MS = 250

/**
 * Keep each audit list and its pagination cursor scoped to one query and connection.
 * @param read Fetch the first page for an empty cursor, or continue the current query.
 * @param visible Whether the section is expanded and may fetch records.
 * @returns Current rows, status, and actions to refresh, debounce filters or append a page.
 */
export function useAuditLog<Row>(
  read: (cursor: string) => Promise<{ rows: Row[], next?: string }>,
  visible = () => true
) {
  const connection = useConnectionStore()
  const rows = shallowRef<Row[]>([])
  const next = shallowRef<string>()
  const error = shallowRef<string>()
  const loading = shallowRef<boolean>(false)
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  async function load(cursor: string) {
    const current = ++revision
    loading.value = true
    try {
      const page = await read(cursor)
      if (current !== revision) return
      rows.value = cursor ? [...rows.value, ...page.rows] : page.rows
      next.value = page.next
      error.value = undefined
    } catch (cause) {
      if (current === revision) error.value = errorText(cause)
    } finally {
      if (current === revision) loading.value = false
    }
  }

  function refresh(debounce = false) {
    clearTimeout(timer)
    revision++
    rows.value = []
    next.value = undefined
    error.value = undefined
    loading.value = !!connection.version && visible()
    if (!loading.value) return
    if (!debounce) return load('')
    timer = setTimeout(() => load(''), AUDIT_FILTER_DELAY_MS)
  }

  function more() {
    if (next.value && !loading.value) return load(next.value)
  }

  watch([() => connection.version, visible], () => refresh(), { immediate: true, flush: 'sync' })
  onScopeDispose(() => {
    clearTimeout(timer)
    revision++
  })

  return { rows, next, error, loading, refresh, more }
}
