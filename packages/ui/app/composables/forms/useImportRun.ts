import { onScopeDispose, shallowRef } from 'vue'
import { errorText } from '~/lib/error'
import { IDLE_RUN, reduceImportRun, type ImportHandle, type ImportHandlers, type ImportRunEvent } from '~/lib/import/types'

/**
 * Follow one cancellable import until its report arrives or the stream closes.
 * @param ready Whether the current preview and selection can be submitted.
 * @param execute Create the source-specific request and bind its progress listener.
 * @param settled Refresh dependent data even after partial or cancelled imports.
 * @returns Run state and actions for the owning import screen.
 */
export function useImportRun(ready: () => boolean, execute: (handlers: ImportHandlers) => ImportHandle, settled?: () => void) {
  const run = shallowRef(IDLE_RUN)
  let handle: ImportHandle | undefined

  function dispatch(event: ImportRunEvent) {
    run.value = reduceImportRun(run.value, event)
  }

  async function start() {
    if (run.value.phase !== 'idle' || !ready()) return
    dispatch({ type: 'start' })
    try {
      handle = execute({ onProgress: progress => dispatch({ type: 'progress', progress }) })
      const report = await handle.done
      dispatch(report ? { type: 'report', report } : { type: 'cancelled' })
    } catch (cause) {
      dispatch({ type: 'failed', error: errorText(cause) })
    } finally {
      handle = undefined
      settled?.()
    }
  }

  function cancel() {
    handle?.cancel()
  }

  function reset() {
    if (!handle) run.value = IDLE_RUN
  }

  onScopeDispose(cancel)
  return { run, start, cancel, reset }
}
