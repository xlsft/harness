import { computed, onScopeDispose, reactive, ref } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import { useActionConfirmation } from './useActionConfirmation'
import type { TestProviderResponse } from '~/gen/harness/llm/v1/providers_pb'
import type { ProviderPatch, ProviderView } from '~/lib/providers/types'
import { errorText } from '~/lib/error'

const PROVIDER_CONFIRM_MS = 4000

/**
 * Keep test results and disconnect confirmation local to one connected provider.
 * @param props The displayed connection, including its current enabled state.
 * @param emit Notify the owning section after mutations and failures.
 * @param saved Refresh any connection-specific data after a primary edit.
 * @returns Shared header controls and the action runner for provider-specific editors.
 */
export function useProviderCard(props: { provider: ProviderView }, emit: {
  (event: 'error', message: string): void
  (event: 'changed'): void
}, saved?: () => void) {
  const providersStore = useProvidersStore()
  const provider = computed<ProviderView>(() => props.provider)
  const busy = reactive(new Set<string>())
  const editing = ref<boolean>(false)
  const test = ref<TestProviderResponse>()
  const checks = useConnectionActions(() => provider.value.id, (_, message) => emit('error', message))
  const { confirming, confirmAction } = useActionConfirmation()
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  onScopeDispose(() => {
    disposed = true
    clearTimeout(timer)
  })

  async function run(key: string | undefined, operation: () => Promise<unknown>) {
    if (disposed || (key && busy.has(key))) return false
    if (key) busy.add(key)
    try {
      await operation()
      return true
    } catch (cause) {
      if (!disposed) emit('error', errorText(cause))
      return false
    } finally {
      if (key) busy.delete(key)
    }
  }

  async function mutate(key: string | undefined, operation: () => Promise<unknown>, applied?: () => void) {
    if (!await run(key, operation) || disposed) return false
    applied?.()
    emit('changed')
    return true
  }

  async function commit(request: () => Promise<ProviderView>, target: 'primary' | 'credential') {
    // The credential editor owns its submission lock. Separate keys can change independently.
    if (target === 'credential') return mutate(undefined, request)
    const ok = await mutate('save', request, () => {
      editing.value = false
      checks.cancel()
      test.value = undefined
    })
    if (ok) saved?.()
    return ok
  }

  function save(patch: ProviderPatch) {
    return commit(() => providersStore.update(provider.value.id, patch), 'primary')
  }

  const actions = reactive({
    testing: computed(() => checks.busy(provider.value.id, 'test')),
    confirming: computed(() => confirming.value === provider.value.id),
    test,
    async check() {
      const { id } = provider.value
      if (disposed || checks.busy(id, 'test')) return
      await checks.run(id, async (signal) => {
        const result = await providersStore.testProvider({ providerId: id }, { signal })
        if (!signal.aborted) test.value = result
      }, 'test')
    },
    async toggle() {
      const { id, enabled } = provider.value
      await mutate('toggle', () => providersStore.update(id, { enabled: !enabled }))
    },
    async disconnect() {
      const { id } = provider.value
      clearTimeout(timer)
      if (!confirmAction(id)) {
        timer = setTimeout(() => (confirming.value = ''), PROVIDER_CONFIRM_MS)
        return
      }
      await mutate('remove', () => providersStore.deleteProvider({ id }))
    }
  })
  return { provider, providersStore, actions, run, mutate, busy, editing, save, commit }
}

/** Card mutation runner and pending keys shared by enabled model editors. */
export type ProviderMutations = Pick<ReturnType<typeof useProviderCard>, 'mutate' | 'busy'>
