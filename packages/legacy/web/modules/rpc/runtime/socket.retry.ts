const SOCKET_RETRY_DEFAULTS = { reconnect: true, maxAttempts: 8, baseDelayMs: 250, maxDelayMs: 5000 }

/** Limits on consecutive retries after a failed ticket request or disconnected socket. */
export type SocketRetryOptions = Partial<typeof SOCKET_RETRY_DEFAULTS>

/**
 * @param dial Request a fresh ticket and open the next socket.
 * @param options Retry limits for this connection.
 * @returns A capped exponential retry timer. Reset it on successful open and permanent close.
 */
export function createSocketRetry(dial: () => Promise<void>, options: SocketRetryOptions) {
  const policy = { ...SOCKET_RETRY_DEFAULTS, ...options }
  let attempts = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  return {
    schedule() {
      if (!policy.reconnect || attempts >= policy.maxAttempts) return false
      const delay = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** attempts)
      attempts++
      timer = setTimeout(() => {
        timer = undefined
        void dial()
      }, delay)
      return true
    },
    reset() {
      clearTimeout(timer)
      timer = undefined
      attempts = 0
    }
  }
}
