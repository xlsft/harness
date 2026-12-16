import { onScopeDispose, watch } from 'vue'

const SIDECAR_PING_MS = 5000

/**
 * Restart the desktop shell once when the connected sidecar disappears.
 * @param lost Reactive connection failure reported by the session store.
 * @returns An action to start monitoring a successfully connected endpoint.
 */
export function useSidecarMonitor(lost: () => boolean) {
  let reloading = false
  let timer: ReturnType<typeof setInterval> | undefined
  let pending: AbortController | undefined

  function stop() {
    clearInterval(timer)
    pending?.abort()
    pending = undefined
  }

  function reconnect() {
    if (reloading) return
    reloading = true
    stop()
    window.location.reload()
  }

  async function ping(url: string) {
    if (pending) return
    const request = new AbortController()
    pending = request
    try {
      await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: request.signal })
    } catch {
      if (!request.signal.aborted) reconnect()
    } finally {
      if (pending === request) pending = undefined
    }
  }

  let disposed = false
  onScopeDispose(() => {
    disposed = true
    stop()
  })
  watch(lost, (failed) => {
    if (failed) reconnect()
  })

  return (url: string) => {
    if (disposed || reloading) return
    stop()
    timer = setInterval(() => ping(url), SIDECAR_PING_MS)
  }
}
