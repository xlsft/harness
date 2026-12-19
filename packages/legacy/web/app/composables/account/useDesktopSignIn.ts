import { getCurrentScope, onMounted, onScopeDispose, ref, watch } from 'vue'
import { useAppearance } from '~/composables/settings/useAppearance'
import { resolvePageTheme } from '~/themes/page'
import { signInServer, takeAutoSignIn } from '~/lib/account/recent'
import { errorText } from '~/lib/error'
import { cancelLogin, login, machineConfig, type DesktopUpgrade } from '~~/modules/platform/desktop'

type LoginAttempt = { stop?: () => void }

/**
 * Own one desktop device login and its listener for the lifetime of the sign-in form.
 * @param startupError Failure reported by the shell while connecting the signed-in account.
 * @param signedIn Continue desktop startup after the active login succeeds.
 * @param incompatible Version restriction detected while reopening an account.
 * @returns Server selection, verification state and actions for the sign-in view.
 */
export function useDesktopSignIn(startupError: () => string | undefined, signedIn: () => void, incompatible?: DesktopUpgrade) {
  const { theme } = useAppearance()
  const scope = getCurrentScope()
  const upgrade = ref(incompatible)
  const server = ref<string>('')
  const checking = ref(true)
  const managed = ref<boolean>(false)
  const state = ref<{ busy?: boolean, error?: string, code?: { uri: string, value: string } }>({ error: startupError() })
  let active: LoginAttempt | undefined

  function stop() {
    const previous = active
    active = undefined
    previous?.stop?.()
  }

  function fail(error: string) {
    stop()
    state.value = { error }
  }

  async function start() {
    const url = server.value.trim().replace(/\/+$/, '')
    if (checking.value || !url || upgrade.value || state.value.busy) return
    const attempt: LoginAttempt = {}
    active = attempt
    state.value = { busy: true }
    signInServer.remember(url)
    try {
      const unsubscribe = await login(url, (event) => {
        if (active !== attempt) return
        if (event.event === 'code') {
          state.value.code = { uri: event.verification_uri, value: event.user_code }
        } else if (event.event === 'error') {
          fail(event.message)
          upgrade.value = event.incompatible
        } else if (event.event === 'signed_in') {
          stop()
          state.value.busy = undefined
          signedIn()
        }
      }, resolvePageTheme(theme.value).toString())
      // The shell can send a terminal event before returning the listener handle.
      if (active === attempt) attempt.stop = unsubscribe
      else unsubscribe()
    } catch (cause) {
      if (active === attempt) fail(errorText(cause))
    }
  }

  async function cancel() {
    if (!active) return
    stop()
    const current = state.value
    try {
      await cancelLogin()
      if (scope?.active && state.value === current) state.value = {}
    } catch (cause) {
      if (scope?.active && state.value === current) fail(errorText(cause))
    }
  }

  watch(startupError, (message) => {
    if (message) fail(message)
  })
  onScopeDispose(stop)
  onMounted(async () => {
    server.value = signInServer.read()
    try {
      const machine = await machineConfig()
      if (scope?.active && machine.serverUrl) {
        server.value = machine.serverUrl
        managed.value = true
      }
    } catch {
      // Older shells have no machine configuration and allow manual server entry.
    }
    checking.value = false
    if (scope?.active && takeAutoSignIn() && !upgrade.value) await start()
  })

  function disconnected() {
    upgrade.value = undefined
    state.value = {}
    if (!managed.value) server.value = ''
  }

  return { server, checking, managed, state, start, cancel, upgrade, disconnected }
}
