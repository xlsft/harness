import { canRetry, useRecoveryStore } from '~/stores/recovery.store'
import { tt } from '~~/modules/locales/runtime'
import { getLifecycle, type SessionOwner } from './lifecycle'
import type { DeviceSettings, SessionTransport } from '~~/modules/rpc/runtime/types'

/** @returns Local device preferences until the first client read completes in this window. */
export function createDevicePreferenceState() {
  const deviceSettings: DeviceSettings = { theme: '', notifications: true, imageModel: '', allowRemoteStarts: false }
  return { deviceSettings, deviceSettingsLoaded: false }
}

type Owner = SessionOwner & ReturnType<typeof createDevicePreferenceState> & {
  transport: Pick<SessionTransport, 'getDeviceSettings' | 'updateDeviceSettings'> | null
}

/** Share the current device snapshot across startup, session events and preference editors. */
export const devicePreferenceActions = {
  async refreshDeviceSettings() {
    const client = this.transport
    if (!client) return
    const lifecycle = getLifecycle(this)
    const current = lifecycle.observeConnection()
    const accept = lifecycle.beginRead('preferences')
    const settings = await client.getDeviceSettings()
    if (!current()) return
    if (accept()) this.deviceSettings = settings
    // A successful first read enables theme synchronization even if a newer save supplied the snapshot.
    this.deviceSettingsLoaded = true
  },

  async updateDeviceSettings(patch: Partial<DeviceSettings>) {
    const previous = this.deviceSettings
    this.deviceSettings = { ...previous, ...patch }
    const client = this.transport
    if (!client) return
    const recovery = useRecoveryStore()
    const optimistic = this.deviceSettings
    const lifecycle = getLifecycle(this)
    const current = lifecycle.observeConnection()
    const accept = lifecycle.beginRead('preferences')
    try {
      const settings = await client.updateDeviceSettings(patch)
      if (accept()) this.deviceSettings = settings
    } catch (error) {
      if (!current() || this.deviceSettings !== optimistic) throw error
      const temporary = canRetry(error)
      let confirmed = previous
      if (temporary) {
        // A lost response does not imply that writing device settings failed.
        try {
          confirmed = await client.getDeviceSettings()
        } catch {
          // Without a fresh snapshot only the last known settings can be displayed.
          confirmed = previous
        }
        if (!current() || this.deviceSettings !== optimistic) throw error
      }
      this.deviceSettings = confirmed
      if (!temporary) throw error
      const keys = Object.keys(patch) as (keyof DeviceSettings)[]
      if (keys.every(key => confirmed[key] === patch[key])) return
      const snapshot = this.deviceSettings
      const fields = {
        theme: tt('Theme'),
        notifications: tt('Notifications'),
        imageModel: tt('Image model'),
        allowRemoteStarts: tt('Remote starts')
      }
      const valid = () => current() && this.deviceSettings === snapshot
      const saved = await recovery.offer(error, {
        title: tt('Save device settings?'),
        explanation: tt('Try saving these settings again on this device? {0}', [keys.map(key => fields[key]).join(', ')]),
        current: valid,
        perform: async () => {
          const settings = await client.updateDeviceSettings(patch)
          if (valid() && accept()) this.deviceSettings = settings
        }
      })
      if (!saved && valid()) throw error
    }
  }
} satisfies ThisType<Owner>
