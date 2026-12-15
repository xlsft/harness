import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useSessionStore } from './session.store'
import type { ClassifierOverride, ClassifierSettings, MyClassifier } from '~/lib/providers/types'

/** Shares classifier defaults and per-user overrides across provider rows. */
export const useClassifierStore = defineStore('classifier', () => {
  const store = useSessionStore()
  const error = ref<string>()
  function api() {
    if (!store.transport) throw new Error('Not connected')
    return store.transport.providers()
  }
  const settings = ref<ClassifierSettings | null>(null)
  const my = ref<MyClassifier | null>(null)
  const message = (e: unknown) => (e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e))

  // The caller's view of the default follows the admin's edits.
  function syncDefault() {
    if (!settings.value || !my.value) return
    my.value = { ...my.value, defaultProviderId: settings.value.enabled ? settings.value.providerId : '', defaultLlmModel: settings.value.llmModel }
  }

  async function saveDefault(patch: Partial<ClassifierSettings>) {
    if (!settings.value) return
    const before = settings.value
    settings.value = { ...before, ...patch }
    error.value = undefined
    try {
      settings.value = await api().setClassifier({ ...settings.value, enabled: !!settings.value.providerId })
    } catch (e) {
      settings.value = before
      error.value = message(e)
    }
    syncDefault()
  }

  async function setMine(patch: Partial<ClassifierOverride>) {
    if (!my.value) return
    const before = my.value
    const mine = { ...before.mine, ...patch }
    if (mine.choice !== 'provider') mine.providerId = ''
    my.value = { ...before, mine }
    error.value = undefined
    try {
      my.value = await api().setMyClassifier(mine)
    } catch (e) {
      my.value = before
      error.value = message(e)
    }
  }

  async function load(admin: boolean) {
    error.value = undefined
    try {
      const [m, s] = await Promise.all([api().getMyClassifier(), admin ? api().getClassifier() : Promise.resolve(null)])
      my.value = m
      settings.value = s
    } catch (e) {
      error.value = message(e)
    }
  }

  const effectiveProviderId = computed<string>(() => {
    const m = my.value
    if (!m) return ''
    if (m.mine.choice === 'provider') return m.mine.providerId
    return m.mine.choice === 'none' ? '' : m.defaultProviderId
  })

  watch(() => store.transport, () => {
    error.value = undefined
    settings.value = null
    my.value = null
  }, { flush: 'sync' })

  return {
    error: error as Readonly<typeof error>,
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
