<script setup lang="ts">
// The web UI connects as configured (mock or a client URL). In the desktop shell it first checks the sign-in
// with the shell, then asks it for the sidecar's endpoint (lib/desktop.ts).
import { agentEndpoint, authStatus, guardQuit, isDesktop } from '~~/modules/platform/desktop'
import { ideHost } from '~~/modules/platform/ide'
import { primeSounds } from '~/lib/sound'
import { ConnectTransport } from '~~/modules/rpc/runtime'
import { browserClientEndpoint, forgetClientEndpoint } from '~~/modules/platform/endpoint'

useSeoMeta({
  title: 'xlsft`s harness',
  description: 'xlsft`s harness: agent sessions, tools and artifacts.'
})

const store = useSessionStore()
const desktop = isDesktop()
const dev = import.meta.dev
useTurnNotifications()
useUserNotifications()
useDeviceSettings()
// Browsers keep audio locked until the user interacts: decode the notification sounds on the first gesture.
onMounted(primeSounds)
useScreenReader().start()
useHead({ htmlAttrs: { lang: currentLocale() } })
const config = useRuntimeConfig()
// Served by the server itself: a client to connect to, or the console for what needs none (components/WebConsole.vue).
const ide = ideHost()
const web = !desktop && !ide && String(config.public.transport) === 'web'
const phase = ref<'checking' | 'signin' | 'ready' | 'web'>(desktop ? 'checking' : 'ready')
const webError = ref('')

// Quitting the desktop app warns while work is still running here: sessions in a turn, background tasks, agents.
const { runningWork } = useRunningWork()
if (desktop) guardQuit(() => runningWork('Quitting stops them.'))
if (desktop) startAppUpdateChecks()
const signInError = ref('')

async function connectDesktop() {
  phase.value = 'checking'
  try {
    const status = await authStatus()
    if (!status.signed_in) {
      phase.value = 'signin'
      return
    }
    store.account = { name: status.name ?? '', server: status.server ?? '', role: status.role ?? '' }
    const ep = await agentEndpoint()
    await store.init(new ConnectTransport(ep.url, ep.token))
    endpointUrl = ep.url
    phase.value = 'ready'
    // harness:// links wait in the shell until here: signed in and connected.
    startDeepLinks()
  } catch (err) {
    signInError.value = err instanceof Error ? err.message : String(err)
    phase.value = 'signin'
  }
}

// Desktop: the sidecar can go away (app restart in dev, crash). When the store sees a network error, or the
// periodic ping finds the endpoint gone, reload: the shell starts a new sidecar and sessions resume from history.
let endpointUrl = ''
let reloading = false
function reconnect() {
  if (reloading) return
  reloading = true
  window.location.reload()
}

if (desktop) {
  onMounted(async () => {
    await connectDesktop()
    const timer = setInterval(async () => {
      if (!endpointUrl) return
      try {
        await fetch(endpointUrl, { mode: 'no-cors', cache: 'no-store' })
      } catch {
        reconnect()
      }
    }, 5000)
    onBeforeUnmount(() => clearInterval(timer))
  })
  watch(() => store.connectionLost, lost => lost && reconnect())
} else if (web) {
  if (import.meta.client) {
    const endpoint = browserClientEndpoint()
    if (!endpoint) {
      phase.value = 'web'
    } else {
      await store.init(new ConnectTransport(endpoint.url, endpoint.token))
      if (!store.ready) {
        // Forgotten, so a reload is not stuck on it; the form offers it again.
        webError.value = store.error || 'no answer'
        forgetClientEndpoint()
        phase.value = 'web'
      }
    }
  }
} else if (ide) {
  // In an editor: the extension started or found the client and put its endpoint in the page.
  await store.init(new ConnectTransport(ide.url, ide.token))
  useIdeHost()
} else {
  await store.init()
}
</script>

<template>
  <UApp :tooltip="{ delayDuration: 500 }">
    <div
      v-if="desktop && dev"
      aria-hidden="true"
      class="pointer-events-none fixed inset-0 z-[100] rounded-[26px] border border-warn"
    />
    <DevBuildBadge
      v-if="desktop"
      class="pointer-events-none fixed top-[12px] left-[88px] z-50"
    />
    <DesktopSignIn
      v-if="phase === 'signin'"
      :error="signInError"
      @signed-in="connectDesktop"
    />
    <!-- The whole screen drags the window while the client is checked; the mark lets the drag through. -->
    <div
      v-else-if="phase === 'checking'"
      data-tauri-drag-region
      class="fixed inset-0 flex items-center justify-center"
    >
      <UiLoader class="pointer-events-none" />
    </div>
    <WebConsole
      v-else-if="phase === 'web'"
      :error="webError"
    />
    <template v-else>
      <NuxtPage />
      <ScreenReaderRegions />
      <SshHostBar />
      <SettingsModal />
      <SearchModal />
      <MoveSessionDialog />
    </template>
  </UApp>
</template>
