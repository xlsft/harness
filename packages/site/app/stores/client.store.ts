import { defineStore } from 'pinia'
import { resolveDownloads, resolvePlatform } from '~/utils/client'

/** Provides the detected platform and the latest published desktop installers. */
export const useClientStore = defineStore('client', () => {
  const releases = 'https://github.com/xlsft/harness/releases'
  const fallback = '1.0.0-rc.1'
  const state = ref<{
    platform?: ReturnType<typeof resolvePlatform>
    links?: ReturnType<typeof resolveDownloads>
  }>({})

  const methods = {
    download(name: 'ARM64' | 'Intel') {
      if (state.value.links) return state.value.links[name] ?? `${releases}/latest`
      // Keep a verified installer available before the API responds and during rate limits.
      return `${releases}/download/v${fallback}/harness_${fallback}_darwin_${name === 'Intel' ? 'amd64' : 'arm64'}.dmg`
    },
    async detect() {
      const { userAgent, maxTouchPoints } = navigator
      state.value.platform = resolvePlatform(userAgent, maxTouchPoints)
      if (state.value.platform !== 'ARM64' || !/Macintosh|Mac OS X/i.test(userAgent)) return
      const hints = (navigator as Navigator & {
        userAgentData?: { getHighEntropyValues: (keys: string[]) => Promise<{ architecture?: string }> }
      }).userAgentData
      try {
        const cpu = await hints?.getHighEntropyValues(['architecture'])
        state.value.platform = resolvePlatform(userAgent, maxTouchPoints, cpu?.architecture)
      } catch {
        // Browsers can withhold CPU hints. The architecture remains selectable in the menu.
        state.value.platform = 'ARM64'
      }
    },
    async load(signal: AbortSignal) {
      try {
        const release = await $fetch<{ assets: Parameters<typeof resolveDownloads>[0] }>('https://api.github.com/repos/xlsft/harness/releases/latest', {
          signal, timeout: 5000, retry: 0
        })
        state.value.links = resolveDownloads(release.assets)
      } catch {
        if (!signal.aborted) state.value.links = undefined
      }
    }
  }

  return { state: state as Readonly<typeof state>, ...methods }
})
