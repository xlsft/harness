import { effectScope, nextTick, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useDeviceSettings } from '~/composables/settings/useDeviceSettings'
import type { AppearanceMode } from '~/themes'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const appearance = ref<{ mode: AppearanceMode }>({ mode: 'dark' })
  const deviceSettings = reactive({ theme: '' })
  const update = vi.fn(async ({ theme }: { theme: AppearanceMode }) => {
    deviceSettings.theme = theme
  })
  const store = reactive({
    deviceSettingsLoaded: false, deviceSettings,
    updateDeviceSettings: update, quietly: vi.fn()
  })
  vi.stubGlobal('useSessionStore', () => store)
  vi.stubGlobal('useAppearance', () => ({
    appearance, setMode: (mode: AppearanceMode) => {
      appearance.value.mode = mode
    }
  }))
  const scope = effectScope()
  scope.run(useDeviceSettings)
  return { store, appearance, update, scope }
}

it('seeds a blank device only after loading and stops publishing on disposal', async () => {
  const { store, appearance, update, scope } = setup()
  appearance.value.mode = 'light'
  await nextTick()
  expect(update).not.toHaveBeenCalled()
  store.deviceSettingsLoaded = true
  await nextTick()
  expect(update).toHaveBeenCalledExactlyOnceWith({ theme: 'light' })
  scope.stop()
  appearance.value.mode = 'system'
  await nextTick()
  expect(update).toHaveBeenCalledOnce()
})

it('applies initial and external themes without echoing them back to the client', async () => {
  const { store, appearance, update, scope } = setup()
  store.deviceSettingsLoaded = true
  store.deviceSettings.theme = 'light'
  await nextTick()
  expect(appearance.value.mode).toBe('light')
  store.deviceSettings.theme = 'system'
  await nextTick()
  expect(appearance.value.mode).toBe('system')
  expect(update).not.toHaveBeenCalled()
  appearance.value.mode = 'dark'
  await nextTick()
  expect(update).toHaveBeenCalledExactlyOnceWith({ theme: 'dark' })
  scope.stop()
})
