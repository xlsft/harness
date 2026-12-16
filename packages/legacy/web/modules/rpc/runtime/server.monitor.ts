import { Code, ConnectError, type Interceptor } from '@connectrpc/connect'

const CHECK_MS = 15_000
const RETRY_MS = 2_500
const TIMEOUT_MS = 6_000

function proxyOffline(error: unknown) {
  return error instanceof ConnectError && error.code === Code.Unavailable && error.rawMessage === 'harness server is unreachable'
}

/**
 * Observe the server behind the local client. Local commands can still succeed during an outage.
 * @returns A transport interceptor and a cancellable reachability check for the active connection.
 */
export function createServerMonitor() {
  let failed = false
  let notify: ((offline: boolean) => void) | undefined
  let revision = 0

  const intercept: Interceptor = next => async (request) => {
    try {
      return await next(request)
    } catch (error) {
      if (proxyOffline(error)) {
        revision++
        failed = true
        notify?.(true)
      }
      throw error
    }
  }

  function start(probe: (options: { signal: AbortSignal, timeoutMs: number }) => Promise<unknown>, report: (offline: boolean) => void) {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let pending = false

    function schedule() {
      clearTimeout(timer)
      timer = setTimeout(check, failed ? RETRY_MS : CHECK_MS)
    }

    function update(value: boolean) {
      failed = value
      report(value)
      if (!pending) schedule()
    }

    async function check() {
      const current = revision
      pending = true
      let offline = false
      try {
        await probe({ signal: controller.signal, timeoutMs: TIMEOUT_MS })
      } catch (error) {
        const code = ConnectError.from(error).code
        offline = code === Code.Unavailable || code === Code.DeadlineExceeded || code === Code.Unknown
      } finally {
        pending = false
        if (!controller.signal.aborted) update(current === revision ? offline : failed)
      }
    }

    notify = update
    report(failed)
    void check()
    return () => {
      notify = undefined
      clearTimeout(timer)
      controller.abort()
    }
  }

  return { intercept, start }
}
