import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useProviderSettings } from '~/lib/providers/settings'
import type { ClassifierOverride, ClassifierSettings, MyClassifier } from '~/lib/providers/types'

/** Shares classifier defaults and per-user overrides across provider rows. */
export const useClassifierStore = defineStore('classifier', () => {
  const settings = ref<ClassifierSettings | null>(null)
  const my = ref<MyClassifier | null>(null)
  const { error, request, save } = useProviderSettings(() => {
    settings.value = null
    my.value = null
  })

  // The caller's view of the default follows the admin's edits.
  function syncDefault() {
    if (!settings.value || !my.value) return
    my.value = { ...my.value, defaultProviderId: settings.value.enabled ? settings.value.providerId : '', defaultLlmModel: settings.value.llmModel }
  }

  async function saveDefault(patch: Partial<ClassifierSettings>) {
    if (!settings.value) return
    await save(settings, current => ({ ...current, ...patch }), (api, next) => api.setClassifier({ ...next, enabled: !!next.providerId }), syncDefault)
  }

  async function setMine(patch: Partial<ClassifierOverride>) {
    if (!my.value) return
    await save(my, (current) => {
      const mine = { ...current.mine, ...patch }
      if (mine.choice !== 'provider') mine.providerId = ''
      return { ...current, mine }
    }, (api, next) => api.setMyClassifier(next.mine))
  }

  function load(admin: boolean) {
    return request(
      api => Promise.all([api.getMyClassifier(), admin ? api.getClassifier() : null]),
      ([personal, defaults]) => {
        my.value = personal
        settings.value = defaults
      }
    )
  }

  const effectiveProviderId = computed<string>(() => {
    const m = my.value
    if (!m) return ''
    if (m.mine.choice === 'provider') return m.mine.providerId
    return m.mine.choice === 'none' ? '' : m.defaultProviderId
  })

  return {
    error,
    settings: settings as Readonly<typeof settings>,
    my: my as Readonly<typeof my>,
    effectiveProviderId,
    load,
    // A provider's own default decision model and endpoint apply after a switch.
    setDefault: (id: string) => saveDefault({ providerId: id, model: '', endpoint: '' }),
    setDefaultModel: (id: string) => saveDefault({ llmModel: id }),
    setMine
  }
})
