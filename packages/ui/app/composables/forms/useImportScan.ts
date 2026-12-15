import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'

/**
 * Scope an import preview and its optional write report to one folder and server.
 * @param target Current trimmed folder, or undefined for a computer-wide scan.
 * @param read Read the preview for that target.
 * @returns Preview state and operations that ignore superseded responses.
 */
export function useImportScan<Path extends string | undefined, Scan, Report = never>(
  target: () => Path, read: (path: Path) => Promise<Scan>
) {
  const connection = useConnectionStore()
  const scan = shallowRef<Scan>()
  const report = shallowRef<Report>()
  const busy = ref(false)
  const error = ref('')
  let revision = 0

  function reset() {
    revision++
    scan.value = undefined
    report.value = undefined
    error.value = ''
    busy.value = false
  }
  watch([target, () => connection.version], reset, { flush: 'sync' })
  onScopeDispose(reset)

  async function refresh(write?: (path: Path) => Promise<Report>) {
    if (busy.value || (write && !scan.value)) return
    if (!write) reset()
    const request = ++revision
    const path = target()
    busy.value = true
    error.value = ''
    try {
      if (write) {
        const result = await write(path)
        if (revision !== request) return
        report.value = result
      }
      const preview = await read(path)
      if (revision === request) scan.value = preview
    } catch (cause) {
      if (revision === request) error.value = errorText(cause)
    } finally {
      if (revision === request) busy.value = false
    }
  }

  return { scan, report, busy, error, refresh }
}
