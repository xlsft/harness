import { computed, onScopeDispose, reactive, ref } from 'vue'
import { useActionConfirmation } from './useActionConfirmation'
import type { ProviderView, TestResult } from '~/lib/providers/types'
import { errorText } from '~/lib/error'

const PROVIDER_CONFIRM_MS = 4000

/**
 * Keep test results and disconnect confirmation local to one connected provider.
 * @param props The displayed connection, including its current enabled state.
 * @param emit Notify the owning section after mutations and failures.
 * @returns Shared header controls and the action runner for provider-specific editors.
 */
export function useProviderCard(props: { provider: ProviderView }, emit: {
  (event: 'error', message: string): void
  (event: 'changed'): void
}) {
  const providersStore = useProvidersStore()
  const provider = computed<ProviderView>(() => props.provider)
  const busy = ref<string>()
  const test = ref<TestResult>()
  const { confirming, confirmAction } = useActionConfirmation()
  let timer: ReturnType<typeof setTimeout> | undefined
  onScopeDispose(() => clearTimeout(timer))

  async function run(key: string, operation: () => Promise<unknown>) {
    busy.value = key
    try {
      await operation()
      return true
    } catch (cause) {
      emit('error', errorText(cause))
      return false
    } finally {
      busy.value = undefined
    }
  }

  const actions = reactive({
    testing: computed(() => busy.value === 'test'),
    confirming: computed(() => confirming.value === provider.value.id),
    test,
    async check() {
      await run('test', async () => {
        test.value = await providersStore.test(provider.value.id)
      })
    },
    async toggle() {
      const { id, enabled } = provider.value
      if (await run('toggle', () => providersStore.update(id, { enabled: !enabled }))) emit('changed')
    },
    async disconnect() {
      const { id } = provider.value
      clearTimeout(timer)
      if (!confirmAction(id)) {
        timer = setTimeout(() => (confirming.value = ''), PROVIDER_CONFIRM_MS)
        return
      }
      if (await run('remove', () => providersStore.remove(id))) emit('changed')
    }
  })
  return { provider, providersStore, actions, run, busy, test }
}
