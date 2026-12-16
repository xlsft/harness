type Timer = ReturnType<typeof setTimeout>

/** Session subscriptions and the window lifetime that bounds them. */
export interface SessionOwner {
  readonly transport: object | null
  unsubscribers: Record<string, (replaced?: boolean) => void>
  $dispose(): void
}

const lifecycles = new WeakMap<SessionOwner, ReturnType<typeof createLifecycle>>()

function createMembership(client: SessionOwner['transport']) {
  const reads = new Set<Set<string>>()
  const deleting = new Set<string>()

  function changed(id: string) {
    for (const pending of reads) pending.add(id)
  }

  return {
    client,
    changed,
    beginRead() {
      const pending = new Set(deleting)
      reads.add(pending)
      return { changed: pending, finish: () => reads.delete(pending) }
    },
    beginDeletion(id: string) {
      changed(id)
      deleting.add(id)
      return () => deleting.delete(id)
    }
  }
}

function createLifecycle(owner: SessionOwner) {
  const applied = { models: 0, agents: 0, modes: 0, sessions: 0, preferences: 0 }
  let sequence = 0
  let selection = 0
  let membership = createMembership(owner.transport)
  const watchdogs = new Map<string, Timer>()
  const retries = new Map<string, { attempt: number, timer?: Timer }>()
  const resuming = new Map<string, { client: SessionOwner['transport'], request: Promise<void> }>()
  const listedIdleSince = new Map<string, number>()
  const deferred = new Set<Timer>()
  let stopTickets: (() => void) | undefined
  let stopPolling: (() => void) | undefined
  let probing = false
  let disposed = false

  const methods = {
    beginSelection() {
      const client = owner.transport
      const current = ++selection
      return () => !disposed && owner.transport === client && current === selection
    },
    // A later failure must not invalidate an older successful snapshot.
    beginRead(resource: keyof typeof applied) {
      const client = owner.transport
      const request = ++sequence
      return function accept() {
        if (disposed || client !== owner.transport || request <= applied[resource]) return false
        applied[resource] = request
        return true
      }
    },
    clearWatchdog(id: string) {
      clearTimeout(watchdogs.get(id))
      watchdogs.delete(id)
    },
    watch(id: string, delay: number, restart: () => void) {
      methods.clearWatchdog(id)
      if (!disposed) watchdogs.set(id, setTimeout(restart, delay))
    },
    clearRetry(id: string) {
      clearTimeout(retries.get(id)?.timer)
      retries.delete(id)
    },
    retry(id: string, min: number, max: number, restart: () => void) {
      if (disposed) return
      const retry = retries.get(id) ?? { attempt: 0 }
      clearTimeout(retry.timer)
      const delay = Math.min(min * 2 ** retry.attempt, max)
      retry.attempt++
      retry.timer = setTimeout(() => {
        retry.timer = undefined
        restart()
      }, delay)
      retries.set(id, retry)
    },
    async resume(id: string, run: () => Promise<void>) {
      if (disposed) return
      const pending = resuming.get(id)
      const client = owner.transport
      if (pending && pending.client === client) return pending.request
      const request = run()
      resuming.set(id, { client, request })
      try {
        await request
      } finally {
        if (resuming.get(id)?.request === request) resuming.delete(id)
      }
    },
    defer(delay: number, run: () => void) {
      if (disposed) return
      const timer = setTimeout(() => {
        deferred.delete(timer)
        run()
      }, delay)
      deferred.add(timer)
    },
    probe(delay: number, run: () => void) {
      if (probing || disposed) return
      probing = true
      methods.defer(delay, () => {
        probing = false
        run()
      })
    },
    bindTickets(stop: () => void) {
      stopTickets?.()
      stopTickets = stop
    },
    poll(options: { focus(): void, list(): void, modes(): void, listMs: number, modesMs: number }) {
      if (disposed || stopPolling) return
      window.addEventListener('focus', options.focus)
      const list = setInterval(options.list, options.listMs)
      const modes = setInterval(options.modes, options.modesMs)
      stopPolling = () => {
        window.removeEventListener('focus', options.focus)
        clearInterval(list)
        clearInterval(modes)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      stopTickets?.()
      stopPolling?.()
      for (const stop of Object.values(owner.unsubscribers)) stop(true)
      owner.unsubscribers = {}
      for (const id of watchdogs.keys()) methods.clearWatchdog(id)
      for (const id of retries.keys()) methods.clearRetry(id)
      for (const timer of deferred) clearTimeout(timer)
      deferred.clear()
      resuming.clear()
      listedIdleSince.clear()
    }
  }
  return {
    ...methods,
    get membership() {
      if (membership.client !== owner.transport) membership = createMembership(owner.transport)
      return membership
    },
    listedIdleSince,
    get disposed() {
      return disposed
    }
  }
}

/**
 * Keep stream resources outside serialized Pinia state and release them with the store.
 * @param owner Session store whose transport owns the streams.
 * @returns The lifecycle for this store instance, independent of matching session IDs elsewhere.
 */
export function getLifecycle(owner: SessionOwner) {
  const existing = lifecycles.get(owner)
  if (existing) return existing
  const lifecycle = createLifecycle(owner)
  const dispose = owner.$dispose.bind(owner)
  owner.$dispose = () => {
    lifecycle.dispose()
    dispose()
  }
  lifecycles.set(owner, lifecycle)
  return lifecycle
}
