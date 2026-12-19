import { computed, onScopeDispose, ref, shallowReactive, watch } from 'vue'
import { useSettingsAction } from './useSettingsAction'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import type { UserPreferences } from '~~/modules/rpc/runtime/types'

type ScalarField = { [K in keyof UserPreferences]-?: UserPreferences[K] extends number | boolean ? K : never }[keyof UserPreferences]
type PreferenceField = ScalarField | 'sandbox' | 'modelTuning'

/**
 * @param initial Values displayed while a section waits for the shared preference read.
 * @returns Editable fields (replace nested values as a whole), independent pending flags, group errors and a retry for failed reads.
 */
export function usePreferenceFields<K extends PreferenceField>(initial: Pick<UserPreferences, K>) {
  const preferences = usePreferencesStore()
  const connection = useConnectionStore()
  const form = shallowReactive({ ...initial })
  const pending = shallowReactive(new Set<K>())
  const errors = ref<string[]>([])
  const failure = ref<string>('')
  const loaded = ref<boolean>(false)
  const policy = ref<UserPreferences['managedPolicy']>()
  const error = computed(() => failure.value || errors.value[0])
  let active = true
  onScopeDispose(() => {
    active = false
  })

  async function load(version: number) {
    loaded.value = false
    failure.value = ''
    policy.value = undefined
    errors.value = []
    Object.assign(form, initial)
    pending.clear()
    if (!version) return
    try {
      const saved = await preferences.read()
      if (!active || connection.version !== version) return
      for (const key in initial) form[key] = saved[key]
      policy.value = saved.managedPolicy
      loaded.value = true
    } catch (cause) {
      if (active && connection.version === version) failure.value = errorText(cause)
    }
  }

  watch(() => connection.version, load, { immediate: true })

  function retry() {
    if (failure.value) return load(connection.version)
  }

  async function save<Field extends K>(key: Field, value: UserPreferences[Field], group = 0) {
    const version = connection.version
    if (!version || !loaded.value || pending.has(key) || form[key] === value) return
    const before = form[key]
    form[key] = value
    pending.add(key)
    try {
      const saved = await preferences.update({ [key]: value })
      if (!active || version !== connection.version) return
      form[key] = saved[key]
      errors.value[group] = ''
    } catch (cause) {
      if (!active || version !== connection.version) return
      form[key] = before
      errors.value[group] = errorText(cause)
    } finally {
      if (active && version === connection.version) pending.delete(key)
    }
  }

  return { form, loaded, pending, save, retry, policy, error, errors, failure }
}

/**
 * @param key Account switch loaded alongside a section's device data.
 * @param refresh Optional list refresh after each successful section action.
 * @returns The switch, manual read, optimistic write and shared section action runner.
 */
export function usePreferenceSwitch(key: 'autoMemoryEnabled' | 'hooksEnabled', refresh?: () => Promise<void>) {
  const preferences = usePreferencesStore()
  const enabled = ref<boolean>(true)
  const { error, run } = useSettingsAction(refresh)

  async function read() {
    enabled.value = (await preferences.read())[key]
  }

  async function setEnabled(value: boolean) {
    if (!preferences.connected) return
    const before = enabled.value
    enabled.value = value
    let accepted = false
    await run(async () => {
      enabled.value = (await preferences.update({ [key]: value }))[key]
      accepted = true
    })
    if (!accepted) enabled.value = before
  }

  return { enabled, read, setEnabled, error, run }
}
