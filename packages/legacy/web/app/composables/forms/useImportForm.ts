import { computed, onMounted, ref, watch } from 'vue'
import type { ImportHandle, ImportHandlers } from '~/lib/import/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useImportRun } from './useImportRun'
import { useImportScan } from './useImportScan'

type Imports = ReturnType<typeof useImportsStore>

/**
 * Coordinate previews and streamed submissions for computer and folder imports.
 * @param source Source-specific preview, selection, request and completion rules.
 * @returns Editable selection, readiness, preview and run state, explicit folder scan and retry actions.
 */
export function useImportForm<Scan, Selection>(source: {
  target?: () => string | undefined
  read: (imports: Imports, folder?: string) => Promise<Scan>
  ready: (scan: Scan) => boolean
  execute: (imports: Imports, handlers: ImportHandlers) => ImportHandle
  createSelection: () => Selection
  settled?: () => void
}) {
  const imports = useImportsStore()
  const connection = useConnectionStore()
  const target = source.target ?? (() => undefined)
  const { scan, busy: scanning, error, refresh } = useImportScan(target, (folder) => {
    if (!imports.connected) throw new Error('not connected to the client')
    return source.read(imports, folder)
  })
  const selection = ref<Selection>(source.createSelection())
  const ready = computed<boolean>(() => !!scan.value && source.ready(scan.value))
  let version = connection.version
  const { run, start, cancel, reset, detach } = useImportRun(
    () => imports.connected && ready.value,
    (handlers) => {
      version = connection.version
      return source.execute(imports, handlers)
    },
    () => {
      if (version === connection.version) source.settled?.()
    }
  )

  function load() {
    if (run.value.phase === 'idle') return refresh()
  }

  function again() {
    if (run.value.phase === 'running') return
    reset()
    selection.value = source.createSelection()
    return load()
  }

  function loadComputer() {
    if (target() === undefined) void load()
  }

  onMounted(loadComputer)
  // The catalog closes this editor. Let the old machine finish independently.
  watch(() => connection.version, detach, { flush: 'sync' })
  return { selection, ready, scan, scanning, error, load, run, start, cancel, again }
}
