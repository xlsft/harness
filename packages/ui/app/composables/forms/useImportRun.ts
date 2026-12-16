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
  let cancelStream: (() => void) | undefined

  function dispatch(event: ImportRunEvent) {
    run.value = reduceImportRun(run.value, event)
  }

  async function start() {
    if (run.value.phase !== 'idle' || !ready()) return
    dispatch({ type: 'start' })
    let current = true
    try {
      const handle = execute({
        onProgress(progress) {
          if (current) dispatch({ type: 'progress', progress })
        }
      })
      cancelStream = () => handle.cancel()
      const report = await handle.done
      dispatch(report ? { type: 'report', report } : { type: 'cancelled' })
    } catch (cause) {
      dispatch({ type: 'failed', error: errorText(cause) })
    } finally {
      current = false
      cancelStream = undefined
      settled?.()
    }
  }

  function cancel() {
    const stop = cancelStream
    cancelStream = undefined
    stop?.()
  }

  function reset() {
    if (run.value.phase !== 'running') run.value = IDLE_RUN
  }

  onScopeDispose(cancel)
  return { run, start, cancel, reset }
}
