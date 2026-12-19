import { computed, ref, watch, watchEffect, type Ref } from 'vue'
import { recentAccounts, rememberAccount, signInServer, takeAutoSignIn, type RecentAccount } from '~/lib/account/recent'
import { forgetClientEndpoint } from '~~/modules/platform/endpoint'
import { errorText } from '~/lib/error'
import { useAccountStore } from '~/stores/account.store'
import { useSessionStore } from '~/stores/session.store'
import { isDesktop, logout, machineConfig, openExternal } from '~~/modules/platform/desktop'

function resolveHost(server: string) {
  try {
    return new URL(server).host
  } catch {
    // Older shells can supply a bare host, which is already suitable for display.
    return server
  }
}

/** @returns The current host label and desktop sign-out action shared by the menu and profile. */
export function useAccountSession() {
  const session = useSessionStore()
  const host = computed<string>(() => resolveHost(session.account.server))

  async function signOut() {
    await logout()
    window.location.reload()
  }

  function disconnect() {
    if (isDesktop()) return signOut()
    forgetClientEndpoint()
    window.location.reload()
  }

  return { desktop: isDesktop(), host, signOut, disconnect }
}

/**
 * Bind device account history and server selection to the sidebar menu.
 * @param open Whether to refresh the available destinations and machine policy.
 * @returns Session controls, recent identities and the pending or failed switch.
 */
export function useAccountSwitcher(open: Ref<boolean>) {
  const session = useSessionStore()
  const account = useAccountStore()
  const current = useAccountSession()
  const accounts = ref<RecentAccount[]>([])
  const managed = ref<boolean>(false)
  const state = ref<{ pending?: boolean, error?: string }>({})

  if (current.desktop) {
    watchEffect(() => {
      const { server, name } = session.account
      if (server && session.userEmail) rememberAccount({ server, email: session.userEmail, name: account.profile?.name || name || '' })
    })
    watch(open, async (visible, _, cleanup) => {
      if (!visible) return
      state.value.error = undefined
      accounts.value = recentAccounts()
      let active = true
      cleanup(() => {
        active = false
      })
      try {
        const config = await machineConfig()
        if (active) managed.value = !!config.serverUrl
      } catch {
        // Older shells lack machine configuration and accept manual server entry.
        if (active) managed.value = false
      }
    })
  }

  const methods = {
    openServer() {
      open.value = false
      return openExternal(session.account.server)
    },
    async switchTo(url: string) {
      const target = url.trim().replace(/\/+$/, '')
      if (!target || state.value.pending) return
      state.value = { pending: true }
      const previous = signInServer.read()
      signInServer.remember(target, { autoSignIn: true })
      const destination = signInServer.read()
      try {
        await current.signOut()
      } catch (cause) {
        if (signInServer.read() === destination && takeAutoSignIn()) signInServer.remember(previous)
        state.value = { error: errorText(cause) }
      }
    }
  }

  const choices = computed(() => accounts.value.map(entry => ({
    ...entry,
    host: resolveHost(entry.server),
    current: entry.server === session.account.server && entry.email === session.userEmail
  })))

  return { ...current, ...methods, managed, choices, state }
}
