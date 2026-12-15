import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import { createSharedRead } from '~/lib/sharedRead'
import type { AdminUsageReport } from '~/lib/usage/types'
import { downloadCsv } from '~~/modules/platform/download'

const USAGE_DIRECTORY_DAYS = '90'
const DAY_MS = 86_400_000

function resolveRange(days: string) {
  return { from: new Date(Date.now() - Number(days) * DAY_MS).toISOString() }
}

/**
 * Own the filters, report and CSV export for one connection-keyed Usage screen.
 * @returns Editable filters, the latest matching snapshot, picker directory and request status.
 */
export function useUsageReport() {
  const usage = useUsageStore()
  const enterprise = useEnterpriseStore()
  const account = useAccountStore()
  const access = useAccess()
  const range = ref<string>('30')
  const scope = ref<string>('me')
  const isAdmin = ref<boolean>()
  const snapshot = shallowRef<AdminUsageReport>()
  const knownUsers = shallowRef<AdminUsageReport['users']>()
  const loading = ref<boolean>(false)
  const exporting = ref<boolean>(false)
  const error = ref<string>('')

  const directory = createSharedRead(() => usage.getUsage(resolveRange(USAGE_DIRECTORY_DAYS)))
  let disposed = false
  onScopeDispose(() => {
    disposed = true
  })

  async function readReport(selected: string, days: string): Promise<AdminUsageReport> {
    if (selected === 'all' && days === USAGE_DIRECTORY_DAYS) return directory.read()
    const input = resolveRange(days)
    if (selected === 'me') return { report: await usage.getMyUsage(input), users: [] }
    return usage.getUsage(input, selected === 'all' ? undefined : selected)
  }

  onMounted(async () => {
    try {
      await access.load()
      isAdmin.value = access.can('usage.read')
    } catch {
      isAdmin.value = false
    }
  })

  // Permission resolution and filter edits enter through the same read, including edits during startup.
  watch([range, scope, isAdmin], async ([days, selected, admin], _, onCleanup) => {
    if (admin === undefined || !enterprise.connected) return
    let current = true
    onCleanup(() => {
      current = false
    })
    loading.value = true
    try {
      const result = await readReport(selected, days)
      if (!current) return
      snapshot.value = result
      if (selected === 'all') knownUsers.value = result.users
      error.value = ''
    } catch (cause) {
      if (current) error.value = errorText(cause)
    } finally {
      if (current) loading.value = false
    }

    if (!current || !admin || knownUsers.value || !enterprise.connected) return
    try {
      const result = await directory.read()
      if (!disposed) knownUsers.value ??= result.users
    } catch {
      // The picker still offers Only me and Everyone without a directory.
    }
  })

  async function resolveUserId(selected: string) {
    if (selected === 'all') return undefined
    if (selected !== 'me') return selected
    try {
      return (await account.me()).id
    } catch {
      // The server narrows it to the caller for anyone who may not see more.
      return undefined
    }
  }

  async function exportCsv() {
    if (!enterprise.connected || exporting.value) return
    exporting.value = true
    try {
      const input = resolveRange(range.value)
      const userId = await resolveUserId(scope.value)
      if (disposed) return
      const result = await enterprise.exportUsage({ ...input, userId })
      downloadCsv('harness-usage.csv', result.csv)
      error.value = result.truncated ? `Exported the newest ${result.rows} records: the export is limited. Pick a shorter range for the rest.` : ''
    } catch (cause) {
      error.value = errorText(cause)
    } finally {
      exporting.value = false
    }
  }

  return { range, scope, directoryDays: USAGE_DIRECTORY_DAYS, isAdmin, snapshot, knownUsers, loading, error, exporting, exportCsv }
}
