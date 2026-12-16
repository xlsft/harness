import { ref, shallowRef, watch, type Ref } from 'vue'
import { errorText } from '~/lib/error'
import { useConnectionStore } from '~/stores/connection.store'

/**
 * @param read Load the section's data for the active connection. Check the supplied predicate before follow-up requests.
 * @param ready Wait for a prerequisite such as the account preferences.
 * @param scope Optional selection whose changes require a fresh snapshot on the same connection.
 * @returns The current snapshot and mapped failure, cleared when the connection or prerequisite expires.
 */
export function useSettingsRead<T>(read: (current: () => boolean) => Promise<T> | undefined, ready?: Readonly<Ref<boolean>>, scope?: Readonly<Ref<unknown>>) {
  const connection = useConnectionStore()
  const data = shallowRef<T>()
  const failure = ref<string>()

  const version = () => ready && !ready.value ? 0 : connection.version
  watch([version, () => scope?.value], async ([server, selection], _, cleanup) => {
    data.value = undefined
    failure.value = undefined
    if (!server) return
    let active = true
    cleanup(() => {
      active = false
    })
    const current = () => active && server === version() && selection === scope?.value
    try {
      const result = await read(current)
      if (current()) data.value = result
    } catch (cause) {
      if (current()) failure.value = errorText(cause)
    }
  }, { immediate: true })

  return { data, failure }
}
