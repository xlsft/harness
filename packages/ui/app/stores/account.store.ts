import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { useSessionClient } from '~/lib/session/client'
import type { AccountApi, AccountPatch, AccountProfile } from '~/lib/account/types'

/** Provides account operations for the active session connection. */
export const useAccountStore = defineStore('account', () => {
  const { session, client, connected } = useSessionClient()

  const state = { version: 0 }
  const profile = shallowRef<AccountProfile>()
  const error = shallowRef<string>()

  watch(() => session.transport, () => {
    state.version++
    profile.value = undefined
    error.value = undefined
  }, { flush: 'sync' })

  const methods = {
    async load(options: { force?: boolean } = {}) {
      if (!connected.value || (profile.value && !options.force)) return
      const version = ++state.version
      try {
        const next = await client().account().me()
        if (version !== state.version) return
        profile.value = next
        error.value = undefined
      } catch (cause) {
        if (version !== state.version) return
        error.value = cause instanceof Error ? cause.message.replace(/^\[\w+\]\s*/, '') : String(cause)
      }
    },
    async update(patch: AccountPatch) {
      const version = ++state.version
      const next = await client().account().update(patch)
      if (version !== state.version) return
      profile.value = next
      error.value = undefined
    },
    changePassword: (...args: Parameters<AccountApi['changePassword']>) => client().account().changePassword(...args),
    devices: (...args: Parameters<AccountApi['devices']>) => client().account().devices(...args),
    me: (...args: Parameters<AccountApi['me']>) => client().account().me(...args),
    revokeDevice: (...args: Parameters<AccountApi['revokeDevice']>) => client().account().revokeDevice(...args)
  }

  return {
    connected,
    profile: profile as Readonly<typeof profile>,
    error: error as Readonly<typeof error>,
    ...methods
  }
})
