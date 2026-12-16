import { computed, shallowReactive } from 'vue'

/**
 * Queue one decision per requested capability for the current plugin document.
 * @param grant Persist an accepted capability against the displayed content hash.
 * @returns The visible prompt, a shared decision for callers and document cleanup.
 */
export function usePluginPrompts(grant: (name: string) => Promise<boolean>) {
  const denied = new Set<string>()
  const pending = shallowReactive(new Map<string, { decision: Promise<boolean>, resolve: (allow: boolean) => void }>())
  const capability = computed<string | undefined>(() => pending.keys().next().value)

  function ask(name: string) {
    if (denied.has(name)) return
    const waiting = pending.get(name)
    if (waiting) return waiting.decision
    let resolve!: (allow: boolean) => void
    const decision = new Promise<boolean>((answer) => {
      resolve = answer
    })
    pending.set(name, { decision, resolve })
    return decision
  }

  async function decide(allow: boolean) {
    const name = capability.value
    if (!name) return
    const waiting = pending.get(name)
    if (!waiting) return
    const allowed = allow && await grant(name)
    // A replacement document can ask for the same capability before the grant returns.
    if (pending.get(name) !== waiting) return
    if (!allowed) denied.add(name)
    waiting.resolve(allowed)
    pending.delete(name)
  }

  function retire() {
    denied.clear()
    for (const waiting of pending.values()) waiting.resolve(false)
    pending.clear()
  }

  return { capability, ask, decide, retire }
}
