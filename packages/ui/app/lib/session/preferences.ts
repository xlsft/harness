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
    const accept = lifecycle.beginRead('preferences')
    const settings = await client.getDeviceSettings()
    if (client !== this.transport || lifecycle.disposed) return
    if (accept()) this.deviceSettings = settings
    // A successful first read enables theme synchronization even if a newer save supplied the snapshot.
    this.deviceSettingsLoaded = true
  },

  async updateDeviceSettings(patch: Partial<DeviceSettings>) {
    const previous = this.deviceSettings
    this.deviceSettings = { ...previous, ...patch }
    const client = this.transport
    if (!client) return
    const optimistic = this.deviceSettings
    const lifecycle = getLifecycle(this)
    const accept = lifecycle.beginRead('preferences')
    try {
      const settings = await client.updateDeviceSettings(patch)
      if (client === this.transport && accept()) this.deviceSettings = settings
    } catch (error) {
      // Preserve the remote start switch's rollback without reverting a later edit.
      if (patch.allowRemoteStarts !== undefined && this.deviceSettings === optimistic && this.transport === client && !lifecycle.disposed) {
        this.deviceSettings.allowRemoteStarts = previous.allowRemoteStarts
      }
      throw error
    }
  }
} satisfies ThisType<Owner>
