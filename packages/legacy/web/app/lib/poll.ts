/**
 * Wait between status checks without keeping a closed view alive.
 * @param signal Cancellation for the current operation.
 * @param delay Milliseconds between service polls.
 * @returns A promise settled by the timer or cancellation.
 */
export function waitForPoll(signal: AbortSignal, delay: number) {
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    function cancel() {
      clearTimeout(timer)
      resolve()
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}
