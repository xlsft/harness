import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ClientEndpoint } from '~~/modules/platform/endpoint'
import { webHost } from '~~/modules/platform/web'

/** @returns The console's client draft, server identity and browser session actions. */
export function useWebConsole() {
  const sessions = useSessionStore()
  const access = useAccess()
  const form = ref<ClientEndpoint>({ url: webHost.clientAddress, token: '' })
  const state = ref<{ checking?: boolean, email?: string }>({ checking: true })
  const command = computed<string>(() => webHost.resolveCommand(form.value.url))
  const controller = new AbortController()

  onMounted(async () => {
    try {
      const session = await webHost.readSession(controller.signal)
      if (!session || controller.signal.aborted) return
      sessions.connectWeb(session.origin)
      state.value.email = session.email
      await access.load(true)
    } finally {
      state.value.checking = undefined
    }
  })
  onBeforeUnmount(() => controller.abort())

  return {
    state,
    form,
    command,
    signInPath: webHost.signInPath,
    signOut: webHost.signOut,
    connect: () => webHost.connect(form.value)
  }
}
