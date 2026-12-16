import { proxyRefs, shallowRef } from 'vue'
import { useSettingsRead } from './useSettingsRead'
import { useSettingsAction } from './useSettingsAction'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useBrowserStore } from '~/stores/browser.store'

/** @returns Chrome availability and the sites approved on the current device. */
export function useChromeSettings() {
  const service = useBrowserStore()

  return useSettingsRead(async (current) => {
    const browser = await service.getRealChrome({})
    const sites = shallowRef<string[]>(browser?.allowedSites ?? [])
    const { run, error } = useSettingsAction()
    const { pending, run: submit } = useSubmissionLock()

    // Each revocation returns the complete allowlist for this device.
    function revoke(site: string) {
      if (!current()) return
      return submit(() => run(async () => {
        sites.value = (await service.revokeBrowserSite({ site })).allowedSites
      }))
    }

    return proxyRefs({ available: browser?.available ?? false, sites, pending, error, revoke })
  })
}
