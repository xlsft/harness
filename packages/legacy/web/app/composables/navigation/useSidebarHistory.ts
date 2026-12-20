import { computed, onScopeDispose, shallowRef } from 'vue'
import { tt } from '~~/modules/locales/runtime'

/** @returns Navigation controls for the shared sidebar toolbar. */
export function useSidebarHistory() {
  const router = useRouter()
  const entry = shallowRef(router.options.history.state)
  onScopeDispose(router.afterEach(() => {
    entry.value = router.options.history.state
  }))
  return computed(() => [
    { label: tt('Back'), reverse: true, disabled: !entry.value.back, go: () => router.back() },
    { label: tt('Forward'), reverse: false, disabled: !entry.value.forward, go: () => router.forward() }
  ])
}
