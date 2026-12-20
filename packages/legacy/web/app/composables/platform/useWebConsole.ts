import { onBeforeUnmount, onMounted, ref } from 'vue'
import { webHost } from '~~/modules/platform/web'

/** @returns The server identity and browser session actions. */
export function useWebConsole() {
  const sessions = useSessionStore()
  const access = useAccess()
  const state = ref<{ checking?: boolean, failed?: boolean, email?: string }>({})
  const sessionId = webHost.sessionId()
  const controller = new AbortController()

  async function check() {
    if (state.value.checking) return
    state.value = { checking: true }
    try {
      const session = await webHost.readSession(controller.signal, sessionId)
      if (!session || controller.signal.aborted) return
      sessions.connectWeb(session.origin)
      state.value.email = session.email
      await access.load(true)
    } catch {
      if (!controller.signal.aborted) state.value.failed = true
    } finally {
      state.value.checking = undefined
    }
  }
  onMounted(check)
  onBeforeUnmount(() => controller.abort())

  return { state, sessionId, check, signOut: webHost.signOut }
}
