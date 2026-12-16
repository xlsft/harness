import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import type { PresetList, ProviderGroupName, ProviderList } from '~/lib/providers/types'
import { useClassifierStore } from '~/stores/classifier.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useProvidersStore } from '~/stores/providers.store'
import { useSearchSettingsStore } from '~/stores/searchSettings.store'

/**
 * @param group Mounted provider settings section.
 * @param changed Publish a current list to the section owner before loading classifier defaults.
 * @returns Section data, visible error, initial loading state and post-mutation refresh.
 */
export function useProviderCatalog(group: ProviderGroupName, changed?: (list: ProviderList) => void) {
  const connection = useConnectionStore()
  const store = useProvidersStore()
  const search = group === 'search' ? useSearchSettingsStore() : undefined
  const classifier = group === 'classifier' ? useClassifierStore() : undefined
  const snapshot = shallowRef<[ProviderList, PresetList]>()
  const list = computed<ProviderList>(() => snapshot.value?.[0] ?? { providers: [], types: [], canManageGlobal: false })
  const presets = computed<PresetList>(() => snapshot.value?.[1] ?? { presets: [], protocols: [] })
  const loading = shallowRef<boolean>(true)
  const error = shallowRef<string>('')
  let revision = 0

  watch(() => search?.error ?? classifier?.error, (message) => {
    if (message) error.value = message
  })

  async function load(force: boolean) {
    const request = ++revision
    const version = connection.version
    const current = () => request === revision && version === connection.version
    error.value = ''
    try {
      const [catalog] = await Promise.all([store.readCatalog({ force }), search?.load()])
      if (!current()) return
      snapshot.value = catalog
      const [providers] = catalog
      changed?.(providers)
      await classifier?.load(providers.canManageGlobal)
    } catch (cause) {
      if (current()) error.value = errorText(cause)
    } finally {
      if (current()) loading.value = false
    }
  }

  watch(() => connection.version, () => {
    snapshot.value = undefined
    loading.value = true
    void load(false)
  }, { immediate: true })
  onScopeDispose(() => {
    revision++
  })

  return { list, presets, loading, error, refresh: () => load(true) }
}
