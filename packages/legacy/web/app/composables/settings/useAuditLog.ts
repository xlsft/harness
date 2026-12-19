import { storeToRefs } from 'pinia'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { AuditFilter } from '~/lib/enterprise/types'
import { useEnterpriseStore } from '~/stores/enterprise.store'
import { downloadCsv } from '~~/modules/platform/download'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'

const AUDIT_FILTER_DELAY_MS = 250
const AUDIT_MCP_PAGE_SIZE = 50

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

/** @returns Debounced event pages and a separate CSV submission using the same filter snapshot rules. */
export function useAuditEvents() {
  const connection = useConnectionStore()
  const enterprise = useEnterpriseStore()
  const { connected } = storeToRefs(enterprise)
  const empty: AuditFilter = { action: '', actor: '', target: '', outcome: '', from: '', to: '' }
  const filter = ref<AuditFilter>({ ...empty })
  function clearFilters() {
    filter.value = { ...empty }
  }
  const note = ref<string>()
  const snapshot = () => ({ ...filter.value })

  const log = useAuditLog(async (cursor) => {
    const page = await enterprise.listAudit(snapshot(), cursor)
    return { rows: page.events, next: page.nextPageToken }
  })
  watch(filter, () => log.refresh(true), { deep: true, flush: 'sync' })

  const { pending: exporting, submit: exportCsv, error: exportError } = useFormSubmission(async () => {
    note.value = undefined
    const version = connection.version
    const result = await enterprise.exportAudit(snapshot())
    if (version !== connection.version) return
    downloadCsv('harness-audit.csv', result.csv)
    note.value = result.truncated ? `Exported the newest ${result.rows} events: the export is limited. Narrow the dates for the rest.` : `Exported ${result.rows} events.`
  })

  return { ...log, filter, clearFilters, connected, note, exporting, exportCsv, exportError }
}

/** @returns MCP audit pages for the selected action while the section is open. */
export function useMcpAudit() {
  const enterprise = useEnterpriseStore()
  const action = ref<string>('all')
  const open = ref<boolean>(false)
  const log = useAuditLog(async (cursor) => {
    const page = await enterprise.listMcpAudit({
      action: action.value === 'all' ? '' : action.value,
      cursor,
      limit: AUDIT_MCP_PAGE_SIZE
    })
    return { rows: page.entries, next: page.nextCursor }
  }, () => open.value)
  watch(action, () => log.refresh(), { flush: 'sync' })
  return { ...log, action, open }
}

/** @returns Decisions queried by session on demand and narrowed locally by outcome. */
export function useAuditDecisions() {
  const enterprise = useEnterpriseStore()
  const shown = ref<string>('')
  const session = ref<string>('')
  const open = ref<boolean>(false)
  const { rows: decisions, loading, error, refresh } = useAuditLog(async () => {
    const result = await enterprise.listDecisions({ sessionId: session.value.trim() })
    return { rows: result.decisions }
  }, () => open.value)
  const rows = computed(() => shown.value ? decisions.value.filter(d => d.decision === shown.value) : decisions.value)
  return { rows, loading, error, refresh, shown, session, open }
}
