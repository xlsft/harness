import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useSessionStore } from './session.store'
import type { SearchSettings } from '~/lib/providers/types'
import { BUILTIN_SEARCH_ID } from '~/lib/providers/types'

/** Shares search defaults and per-user overrides across provider rows. */
export const useSearchSettingsStore = defineStore('searchSettings', () => {
  const store = useSessionStore()
  const error = ref<string>()
  function api() {
    if (!store.transport) throw new Error('Not connected')
    return store.transport.providers()
  }
  const settings = ref<SearchSettings | null>(null)
  const message = (e: unknown) => (e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e))

  async function save(patch: Partial<SearchSettings>, call: () => Promise<SearchSettings>) {
    const before = settings.value
    if (!before) return
    // Optimistic: the switches flip at once and go back if the server refuses.
    const next = { ...before, ...patch }
    settings.value = { ...next, effectiveProviderId: next.myProviderId || next.defaultProviderId }
    error.value = undefined
    try {
      settings.value = await call()
    } catch (e) {
      settings.value = before
      error.value = message(e)
    }
  }

  watch(() => store.transport, () => {
    error.value = undefined
    settings.value = null
  }, { flush: 'sync' })

  return {
    error: error as Readonly<typeof error>,
    settings: settings as Readonly<typeof settings>,
    effectiveProviderId: computed<string>(() => settings.value?.effectiveProviderId ?? BUILTIN_SEARCH_ID),
    async load() {
      error.value = undefined
      try {
        settings.value = await api().getSearch()
      } catch (e) {
        error.value = message(e)
      }
    },
    setDefault: (id: string) => save({ defaultProviderId: id || BUILTIN_SEARCH_ID }, () => api().setSearchDefault(id)),
    setMine: (id: string) => save({ myProviderId: id }, () => api().setMySearch(id))
  }
})
