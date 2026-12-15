import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useDeviceStore } from '~/stores/device.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  const device = useDeviceStore(pinia)
  const client = new MockTransport({ tick: 0 })
  session.transport = client
  return { device, session, client }
}

it('reads the active device snapshot and returns a detached copy', async () => {
  const { device, session, client } = setup()
  await client.updateDeviceSettings({ allowRemoteStarts: true })
  const read = vi.spyOn(client, 'getDeviceSettings')
  const settings = await device.getDeviceSettings()
  expect(read).toHaveBeenCalledOnce()
  expect(session.deviceSettingsLoaded).toBe(true)
  expect(settings).toEqual(session.deviceSettings)
  settings.allowRemoteStarts = false
  expect(session.deviceSettings.allowRemoteStarts).toBe(true)
  session.$dispose()
})

it('rejects a read that would cross a connection change', async () => {
  const { device, session } = setup()
  const reading = device.getDeviceSettings()
  session.transport = new MockTransport({ tick: 0 })
  await expect(reading).rejects.toThrow('Not connected')
  session.$dispose()
})
