import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const store = useSessionStore(createPinia())
  store.transport = new MockTransport({ tick: 0 })
  return { store, client: store.transport }
}

it('keeps local edits independent until the client answers', async () => {
  const first = useSessionStore(createPinia())
  const second = useSessionStore(createPinia())
  await first.updateDeviceSettings({ notifications: false })
  await first.refreshDeviceSettings()
  expect(first.deviceSettingsLoaded).toBe(false)
  expect(first.deviceSettings.notifications).toBe(false)
  expect(second.deviceSettings.notifications).toBe(true)
  first.$dispose()
  second.$dispose()
})

it('loads client preferences on startup and replaces them on subsequent refreshes', async () => {
  const { store, client } = setup()
  await client.updateDeviceSettings({ theme: 'dark', allowRemoteStarts: true })
  await store.refreshDeviceSettings()
  expect(store.deviceSettingsLoaded).toBe(true)
  expect(store.deviceSettings).toMatchObject({ theme: 'dark', allowRemoteStarts: true })
  await client.updateDeviceSettings({ theme: '', allowRemoteStarts: false })
  await store.refreshDeviceSettings()
  expect(store.deviceSettings).toMatchObject({ theme: '', allowRemoteStarts: false })
  store.$dispose()
})

it('sends only the edited fields, preserving explicit false and empty values', async () => {
  const { store, client } = setup()
  await client.updateDeviceSettings({ theme: 'light', imageModel: 'model' })
  await store.refreshDeviceSettings()
  const saved = { ...store.deviceSettings, imageModel: '', notifications: false, theme: 'system' }
  const update = vi.spyOn(client, 'updateDeviceSettings').mockResolvedValueOnce(saved)
  const pending = store.updateDeviceSettings({ imageModel: '', notifications: false })
  expect(store.deviceSettings).toMatchObject({ theme: 'light', imageModel: '', notifications: false })
  expect(update).toHaveBeenCalledExactlyOnceWith({ imageModel: '', notifications: false })
  await pending
  expect(store.deviceSettings).toEqual(saved)
  store.$dispose()
})

it('allows retry after a failed first read without signaling a loaded theme', async () => {
  const { store, client } = setup()
  vi.spyOn(client, 'getDeviceSettings').mockRejectedValueOnce(new Error('offline'))
  await expect(store.refreshDeviceSettings()).rejects.toThrow('offline')
  expect(store.deviceSettingsLoaded).toBe(false)
  await store.refreshDeviceSettings()
  expect(store.deviceSettingsLoaded).toBe(true)
  store.$dispose()
})
