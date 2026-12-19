import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useProviderSettings } from '~/lib/providers/settings'
import { BUILTIN_SEARCH_ID, type ProvidersApi, type SearchSettings } from '~/lib/providers/types'

/** Shares search defaults and per-user overrides across provider rows. */
export const useSearchSettingsStore = defineStore('searchSettings', () => {
  const settings = ref<SearchSettings | null>(null)
  const { error, request, save } = useProviderSettings(() => {
    settings.value = null
  })

  async function update(patch: Partial<SearchSettings>, send: (api: ProvidersApi) => Promise<SearchSettings>) {
    if (!settings.value) return
    await save(settings, (current) => {
      const next = { ...current, ...patch }
      next.effectiveProviderId = next.myProviderId || next.defaultProviderId
      return next
    }, send)
  }

  return {
    error,
    settings: settings as Readonly<typeof settings>,
    effectiveProviderId: computed<string>(() => settings.value?.effectiveProviderId ?? BUILTIN_SEARCH_ID),
    load: () => request(api => api.getSearch(), (result) => {
      settings.value = result
    }),
    setDefault: (id: string) => update({ defaultProviderId: id || BUILTIN_SEARCH_ID }, api => api.setSearchDefault(id)),
    setMine: (id: string) => update({ myProviderId: id }, api => api.setMySearch(id))
  }
})
