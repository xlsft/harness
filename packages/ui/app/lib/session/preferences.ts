import type { DeviceSettings, SessionTransport } from '~~/modules/rpc/runtime/types'

/** @returns Local device preferences until the first client read completes in this window. */
export function createDevicePreferenceState() {
  const deviceSettings: DeviceSettings = { theme: '', notifications: true, imageModel: '', allowRemoteStarts: false }
  return { deviceSettings, deviceSettingsLoaded: false }
}

type Owner = ReturnType<typeof createDevicePreferenceState> & {
  transport: Pick<SessionTransport, 'getDeviceSettings' | 'updateDeviceSettings'> | null
}

/** Share the current device snapshot across startup, session events and preference editors. */
export const devicePreferenceActions = {
  async refreshDeviceSettings() {
    if (!this.transport) return
    this.deviceSettings = await this.transport.getDeviceSettings()
    this.deviceSettingsLoaded = true
  },

  async updateDeviceSettings(patch: Partial<DeviceSettings>) {
    this.deviceSettings = { ...this.deviceSettings, ...patch }
    if (this.transport) this.deviceSettings = await this.transport.updateDeviceSettings(patch)
  }
} satisfies ThisType<Owner>
