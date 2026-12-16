import { reactive, ref, shallowRef, watch } from 'vue'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import type { AccountDevice } from '~/lib/account/types'
import { errorText } from '~/lib/error'
import { useAccountStore } from '~/stores/account.store'
import { useConnectionStore } from '~/stores/connection.store'

/** @returns The current account's device list, refresh and confirmed sign-out actions. */
export function useAccountDevices() {
  const account = useAccountStore()
  const connection = useConnectionStore()
  const toast = useToast()
  const devices = shallowRef<AccountDevice[]>([])
  const devicesError = ref<string>()
  const { confirming, confirmAction } = useActionConfirmation()
  const revoking = reactive(new Set<string>())
  let reading: Set<string> | undefined

  async function loadDevices() {
    if (!account.connected) return
    // A password change can refresh the list while individual revocations complete.
    const removed = new Set<string>()
    reading = removed
    try {
      const rows = await account.devices()
      if (reading !== removed) return
      devices.value = rows.filter(row => !removed.has(row.id))
      devicesError.value = undefined
    } catch (cause) {
      if (reading === removed) devicesError.value = errorText(cause)
    } finally {
      if (reading === removed) reading = undefined
    }
  }

  async function revoke({ id, current }: AccountDevice) {
    const version = connection.version
    if (!version || current || revoking.has(id) || !confirmAction(id)) return
    revoking.add(id)
    try {
      await account.revokeDevice(id)
      if (version !== connection.version || !revoking.has(id)) return
      reading?.add(id)
      devices.value = devices.value.filter(row => row.id !== id)
    } catch (cause) {
      if (version === connection.version && revoking.has(id)) toast.add({ title: tt('Could not sign the device out'), description: errorText(cause), color: 'error' })
    } finally {
      if (version === connection.version) revoking.delete(id)
    }
  }

  watch(() => connection.version, (version, _, cleanup) => {
    if (!version) return
    cleanup(() => {
      reading = undefined
      devices.value = []
      devicesError.value = undefined
      confirming.value = ''
      revoking.clear()
    })
    void loadDevices()
  }, { immediate: true, flush: 'sync' })

  return { devices, devicesError, loadDevices, revoke, revoking, confirming }
}
