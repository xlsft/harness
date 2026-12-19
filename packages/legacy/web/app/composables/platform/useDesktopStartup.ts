import { onMounted, onScopeDispose, readonly, ref } from 'vue'
import { errorText } from '~/lib/error'
import { tt } from '~~/modules/locales/runtime'
import { agentEndpoint, authStatus, guardQuit, isDesktop, type DesktopUpgrade } from '~~/modules/platform/desktop'
import { useSidecarMonitor } from './useSidecarMonitor'

/**
 * Bind native startup and quit handling to the root component's lifetime.
 * @returns Sign-in state and a reconnect action, or undefined outside the desktop shell.
 */
export function useDesktopStartup() {
  if (!isDesktop()) return

  const sessions = useSessionStore()
  const { runningWork } = useRunningWork()
  const monitor = useSidecarMonitor(() => sessions.connectionLost)
  const state = ref<{ phase: 'checking' | 'signin' | 'ready', error?: string, incompatible?: DesktopUpgrade }>({ phase: 'checking' })
  let disposed = false
  let connecting = false
  let stopLinks: (() => void) | undefined
  let stopQuitGuard: (() => void) | undefined

  async function connect() {
    if (disposed || connecting) return
    connecting = true
    state.value = { phase: 'checking' }
    try {
      const status = await authStatus()
      if (disposed) return
      if (!status.signed_in) {
        state.value = { phase: 'signin', incompatible: status.incompatible }
        return
      }
      sessions.account = { name: status.name ?? '', server: status.server ?? '', role: status.role ?? '' }
      const endpoint = await agentEndpoint()
      if (disposed) return
      await sessions.connect(endpoint.url, endpoint.token)
      if (disposed) return
      if (!sessions.ready) {
        state.value = { phase: 'signin', error: sessions.error || tt('Not connected') }
        return
      }
      monitor(endpoint.url)
      state.value.phase = 'ready'
      // The shell queues links until the signed-in client can handle them.
      stopLinks ??= startDeepLinks()
    } catch (error) {
      if (!disposed) state.value = { phase: 'signin', error: errorText(error) }
    } finally {
      connecting = false
    }
  }

  startAppUpdateChecks()
  onMounted(async () => {
    const stop = await guardQuit(() => runningWork('Quitting stops them.'))
    if (disposed) stop()
    else stopQuitGuard = stop
  })
  onMounted(connect)
  onScopeDispose(() => {
    disposed = true
    stopLinks?.()
    stopQuitGuard?.()
  })

  return { state: readonly(state), connect }
}
