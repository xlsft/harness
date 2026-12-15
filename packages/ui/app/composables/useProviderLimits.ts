import { shallowRef, watch } from 'vue'
import type { ProviderLimitsView } from '~/lib/limits/types'
import type { SessionState } from '~/lib/session/types'
import { useLimitsStore } from '~/stores/limits.store'

/**
 * Tracks one mounted session's limits, discarding results after a switch or unmount.
 * @param session Current session including its engine and turn status.
 * @param skip Whether this view uses agent-supplied limits.
 * @returns The visible provider data, absent when unavailable.
 */
export function useProviderLimits(session: () => SessionState, skip: () => boolean) {
  const store = useLimitsStore()
  const view = shallowRef<ProviderLimitsView>()
  watch(() => {
    const { id, model, remote, status } = session().meta
    return { id, model, remote, status, skip: skip() }
  }, async ({ model, remote, skip }, _, invalidate) => {
    let active = true
    invalidate(() => {
      active = false
    })
    view.value = undefined
    if (skip || remote || !model) return
    try {
      const result = await store.readModel(model)
      if (active) view.value = result
    } catch {
      if (active) view.value = undefined
    }
  }, { immediate: true })
  return view
}
