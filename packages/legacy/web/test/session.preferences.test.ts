import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useRecoveryStore } from '~/stores/recovery.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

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

it('preserves the saved settings when an older event refresh arrives last', async () => {
  const { store, client } = setup()
  await store.refreshDeviceSettings()
  const before = store.deviceSettings
  const read = Promise.withResolvers<typeof before>()
  vi.spyOn(client, 'getDeviceSettings').mockReturnValueOnce(read.promise)
  const pending = store.refreshDeviceSettings()
  await store.updateDeviceSettings({ notifications: false })
  read.resolve(before)
  await pending
  expect(store.deviceSettings.notifications).toBe(false)
  store.$dispose()
})

it('does not publish an older save after the next client snapshot', async () => {
  const { store, client } = setup()
  const save = Promise.withResolvers<typeof store.deviceSettings>()
  vi.spyOn(client, 'updateDeviceSettings').mockReturnValueOnce(save.promise)
  const pending = store.updateDeviceSettings({ theme: 'system' })
  await client.updateDeviceSettings({ theme: 'dark' })
  await store.refreshDeviceSettings()
  save.resolve({ ...store.deviceSettings, theme: 'system' })
  await pending
  expect(store.deviceSettings.theme).toBe('dark')
  store.$dispose()
})

it.each(['replace', 'reconnect', 'dispose'])('drops a pending first read on %s', async (action) => {
  const { store, client } = setup()
  await client.updateDeviceSettings({ theme: 'light' })
  const pending = store.refreshDeviceSettings()
  if (action === 'dispose') store.$dispose()
  else {
    const previous = store.transport
    store.transport = null
    store.transport = action === 'replace' ? new MockTransport({ tick: 0 }) : previous
  }
  await pending
  expect(store.deviceSettingsLoaded).toBe(false)
  expect(store.deviceSettings.theme).toBe('')
  if (action !== 'dispose') store.$dispose()
})

it('restores the remote start switch when the client refuses the change', async () => {
  const { store, client } = setup()
  vi.spyOn(client, 'updateDeviceSettings').mockRejectedValueOnce(new Error('refused'))
  await expect(store.updateDeviceSettings({ allowRemoteStarts: true })).rejects.toThrow('refused')
  expect(store.deviceSettings.allowRemoteStarts).toBe(false)
  store.$dispose()
})

it('does not undo a later successful change when a previous request fails', async () => {
  const { store, client } = setup()
  const save = Promise.withResolvers<typeof store.deviceSettings>()
  vi.spyOn(client, 'updateDeviceSettings').mockReturnValueOnce(save.promise)
  const pending = store.updateDeviceSettings({ allowRemoteStarts: true })
  await store.updateDeviceSettings({ allowRemoteStarts: false })
  await store.updateDeviceSettings({ allowRemoteStarts: true })
  save.reject(new Error('refused'))
  await expect(pending).rejects.toThrow('refused')
  expect(store.deviceSettings.allowRemoteStarts).toBe(true)
  store.$dispose()
})

it('finishes the initial read without reverting a newer save', async () => {
  const { store, client } = setup()
  const read = Promise.withResolvers<typeof store.deviceSettings>()
  vi.spyOn(client, 'getDeviceSettings').mockReturnValueOnce(read.promise)
  const older = store.refreshDeviceSettings()
  await store.updateDeviceSettings({ theme: 'dark' })
  read.resolve({ ...store.deviceSettings, theme: '' })
  await older
  expect(store.deviceSettings.theme).toBe('dark')
  expect(store.deviceSettingsLoaded).toBe(true)
  store.$dispose()
})

it('ignores a remote start refusal from a previous connection', async () => {
  const { store, client } = setup()
  const save = Promise.withResolvers<typeof store.deviceSettings>()
  vi.spyOn(client, 'updateDeviceSettings').mockReturnValueOnce(save.promise)
  const pending = store.updateDeviceSettings({ allowRemoteStarts: true })
  store.transport = null
  store.transport = client
  save.reject(new Error('refused'))
  await expect(pending).rejects.toThrow('refused')
  expect(store.deviceSettings.allowRemoteStarts).toBe(true)
  store.$dispose()
})

it('recognizes a saved device change after a lost response without a duplicate write', async () => {
  const { store, client } = setup()
  const save = client.updateDeviceSettings.bind(client)
  const update = vi.spyOn(client, 'updateDeviceSettings').mockImplementationOnce(async (patch) => {
    await save(patch)
    throw new Error('connection lost')
  })
  await store.updateDeviceSettings({ notifications: false })
  expect(update).toHaveBeenCalledOnce()
  expect(store.deviceSettings.notifications).toBe(false)
  store.$dispose()
})

it('restores the confirmed preference and resends only after confirmation', async () => {
  const { store, client } = setup()
  const recovery = useRecoveryStore()
  const update = vi.spyOn(client, 'updateDeviceSettings').mockRejectedValueOnce(new Error('offline'))
  const pending = store.updateDeviceSettings({ notifications: false })
  await vi.waitFor(() => expect(recovery.active?.explanation).toContain('Notifications'))
  expect(store.deviceSettings.notifications).toBe(true)
  await recovery.confirm()
  await pending
  expect(update).toHaveBeenCalledTimes(2)
  expect(store.deviceSettings.notifications).toBe(false)
  store.$dispose()
})
