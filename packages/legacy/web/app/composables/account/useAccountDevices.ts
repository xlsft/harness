import { ref, shallowRef } from 'vue'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import type { Device } from '~/gen/harness/auth/v1/auth_pb'
import { errorText } from '~/lib/error'
import { useAccountStore } from '~/stores/account.store'
import { useAccountConnection } from './useAccountConnection'

/** @returns The current account's device list, refresh and confirmed sign-out actions. */
export function useAccountDevices() {
  const account = useAccountStore()
  const toast = useToast()
  const devices = shallowRef<Device[]>([])
  const devicesError = ref<string>()
  const { confirming, confirmAction } = useActionConfirmation()
  const revoking = ref<Set<string>>(new Set())
  let reading: Set<string> | undefined

  const methods = {
    async loadDevices() {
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
    },
    async revoke({ id, current }: Device) {
      const version = connection.version
      if (!version || current || revoking.value.has(id) || !confirmAction(id)) return
      revoking.value.add(id)
      try {
        await account.revokeDevice(id)
        if (version !== connection.version || !revoking.value.has(id)) return
        reading?.add(id)
        devices.value = devices.value.filter(row => row.id !== id)
      } catch (cause) {
        if (version === connection.version && revoking.value.has(id)) toast.add({ title: tt('Could not sign the device out'), description: errorText(cause), color: 'error' })
      } finally {
        if (version === connection.version) revoking.value.delete(id)
      }
    }
  }

  const connection = useAccountConnection(methods.loadDevices, () => {
    reading = undefined
    devices.value = []
    devicesError.value = undefined
    confirming.value = ''
    revoking.value.clear()
  })

  return { devices, devicesError, revoking, confirming, ...methods }
}
