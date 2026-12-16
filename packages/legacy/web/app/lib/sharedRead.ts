/**
 * Share one outstanding read per owner. Completed results remain the owner's responsibility.
 * @param load Start a read against the owner's current source.
 * @returns A reader that can force a replacement and an invalidator for edits or disconnects.
 */
export function createSharedRead<T>(load: () => Promise<T>) {
  let pending: Promise<T> | undefined

  async function read({ force = false } = {}) {
    if (pending && !force) return pending
    const current = load()
    pending = current
    try {
      return await current
    } finally {
      if (pending === current) pending = undefined
    }
  }

  function invalidate() {
    pending = undefined
  }

  return { read, invalidate }
}
