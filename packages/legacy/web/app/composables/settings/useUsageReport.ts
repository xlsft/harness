import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { errorText } from '~/lib/error'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { AdminUsageReport } from '~/lib/usage/types'
import { downloadCsv } from '~~/modules/platform/download'

const USAGE_DIRECTORY_DAYS = '90'
const DAY_MS = 86_400_000

function resolveRange(days: string) {
  return { from: new Date(Date.now() - Number(days) * DAY_MS).toISOString() }
}

function createUsageReader() {
  const usage = useUsageStore()
  const pending = new Map<string, Promise<AdminUsageReport>>()

  async function request(selected: string, days: string): Promise<AdminUsageReport> {
    const input = resolveRange(days)
    if (selected === 'me') return { report: await usage.getMyUsage(input), users: [] }
    return usage.getUsage(input, selected === 'all' ? undefined : selected)
  }

  return (selected: string, days: string) => {
    const key = `${days}:${selected}`
    const current = pending.get(key)
    if (current) return current
    const read = request(selected, days).finally(() => pending.delete(key))
    pending.set(key, read)
    return read
  }
}

/**
 * Own the filters, report and CSV export for one connection-keyed Usage screen.
 * @returns Editable filters, the latest matching snapshot, picker directory and request status.
 */
export function useUsageReport() {
  const readReport = createUsageReader()
  const enterprise = useEnterpriseStore()
  const account = useAccountStore()
  const connection = useConnectionStore()
  const access = useAccess()
  const range = ref<string>('30')
  const scope = ref<string>('me')
  const isAdmin = ref<boolean>()
  const snapshot = shallowRef<AdminUsageReport>()
  const knownUsers = shallowRef<AdminUsageReport['users']>()
  const loading = ref<boolean>(false)
  const exportNote = ref<string>()
  const error = ref<string>('')

  let disposed = false
  onScopeDispose(() => {
    disposed = true
  })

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
      if (selected === 'all' && days === USAGE_DIRECTORY_DAYS) knownUsers.value = result.users
      error.value = ''
    } catch (cause) {
      if (current) error.value = errorText(cause)
    } finally {
      if (current) loading.value = false
    }

    if (!current || !admin || knownUsers.value || !enterprise.connected) return
    // Everyone for the directory range already attempted this exact request, even on failure.
    if (selected === 'all' && days === USAGE_DIRECTORY_DAYS) return
    try {
      const result = await readReport('all', USAGE_DIRECTORY_DAYS)
      if (!disposed) knownUsers.value ??= result.users
    } catch {
      // The picker still offers Only me and Everyone without a directory.
    }
  })

  async function resolveUserId(selected: string) {
    if (selected === 'all') return undefined
    if (selected !== 'me') return selected
    if (!account.profile?.id) await account.load({ force: true })
    const id = account.profile?.id.trim()
    if (!id) throw new Error(tt('Could not verify your account. Try exporting again.'))
    return id
  }

  const { pending: exporting, submit: exportCsv, error: exportError } = useFormSubmission(async () => {
    if (!enterprise.connected) return
    exportNote.value = undefined
    const input = resolveRange(range.value)
    const version = connection.version
    const current = () => !disposed && enterprise.connected && version === connection.version
    const userId = await resolveUserId(scope.value)
    if (!current()) return
    const result = await enterprise.exportUsage({ ...input, userId })
    if (!current()) return
    downloadCsv('harness-usage.csv', result.csv)
    if (result.truncated) exportNote.value = `Exported the newest ${result.rows} records: the export is limited. Pick a shorter range for the rest.`
  })

  return {
    range, scope, directoryDays: USAGE_DIRECTORY_DAYS, isAdmin, snapshot, knownUsers, loading, error,
    exporting, exportCsv, exportError, exportNote
  }
}
