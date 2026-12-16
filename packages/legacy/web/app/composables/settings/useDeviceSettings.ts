import { watch } from 'vue'
import type { AppearanceMode } from '~/themes'

/** Synchronize the browser appearance with this device while the app is mounted. */
export function useDeviceSettings() {
  const store = useSessionStore()
  const { appearance, setMode } = useAppearance()

  watch(() => store.deviceSettings.theme, (theme) => {
    if (theme && theme !== appearance.value.mode) setMode(theme as AppearanceMode)
  }, { immediate: true })

  // The device's first snapshot wins unless it has no theme yet.
  watch(() => store.deviceSettingsLoaded ? appearance.value.mode : undefined, (mode, previous) => {
    const theme = store.deviceSettings.theme
    if (!mode || mode === theme || (!previous && theme)) return
    store.quietly(store.updateDeviceSettings({ theme: mode }))
  }, { immediate: true })
}
