<script setup lang="ts">
import { useDesktopStartup } from '~/composables/platform/useDesktopStartup'
import { ideHost } from '~~/modules/platform/ide'
import { primeSounds } from '~/lib/sound'
import { browserClientEndpoint, forgetClientEndpoint } from '~~/modules/platform/endpoint'

useSeoMeta({
  title: 'xlsft`s harness',
  description: 'xlsft`s harness: agent sessions, tools and artifacts.'
})

const store = useSessionStore()
const ssh = useSshStore()
const desktop = useDesktopStartup()
const desktopState = desktop?.state
const dev = import.meta.dev
useTurnNotifications()
useUserNotifications()
useDeviceSettings()
useBrandingStore()
// Browsers keep audio locked until the user interacts: decode the notification sounds on the first gesture.
onMounted(primeSounds)
useScreenReader().start()
useHead({ htmlAttrs: { lang: currentLocale() } })
const config = useRuntimeConfig()
// Served by the server itself: a client to connect to, or the console for what needs none (components/web/Console.vue).
const ide = desktop ? null : ideHost()
const web = !desktop && !ide && (config.public.transport === 'web' || !config.public.agentUrl)
const webConsole = ref<{ error?: string }>()

if (web) {
  if (import.meta.client) {
    const endpoint = browserClientEndpoint()
    if (!endpoint) {
      webConsole.value = {}
    } else {
      await store.connect(endpoint.url, endpoint.token)
      if (!store.ready && !ssh.unavailable) {
        // Forgotten, so a reload is not stuck on it; the form offers it again.
        webConsole.value = { error: store.error || 'no answer' }
        forgetClientEndpoint()
      }
    }
  }
} else if (ide) {
  // In an editor: the extension started or found the client and put its endpoint in the page.
  await store.connect(ide.url, ide.token)
  useIdeHost()
} else if (!desktop) {
  await store.init()
}
</script>

<template>
  <UApp :tooltip="{ delayDuration: 500 }">
    <div
      v-if="desktop && dev"
      aria-hidden="true"
      class="pointer-events-none fixed inset-0 z-[100] rounded-[14px] shadow-[inset_0_0_18px_var(--color-warn)] opacity-35"
    />
    <SshHostBar v-if="ssh.unavailable" />
    <DesktopSignIn
      v-else-if="desktopState?.phase === 'signin'"
      :error="desktopState.error"
      :incompatible="desktopState.incompatible"
      @signed-in="desktop?.connect()"
    />
    <!-- The whole screen drags the window while the client is checked; the mark lets the drag through. -->
    <div
      v-else-if="desktopState?.phase === 'checking'"
      data-tauri-drag-region
      class="fixed inset-0 flex items-center justify-center"
    >
      <UiLoader class="pointer-events-none" />
    </div>
    <WebConsole
      v-else-if="webConsole"
      :error="webConsole.error"
    />
    <template v-else>
      <AppReconnect :web="web" />
      <NuxtPage />
      <AppRegions />
      <SshHostBar />
      <SettingsModal />
      <AppRecovery />
      <SearchModal />
      <SessionMove />
    </template>
  </UApp>
</template>
