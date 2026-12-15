import { errorText } from '~/lib/error'
import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { createSharedRead } from '~/lib/sharedRead'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { AccountPatch, AccountProfile } from '~/lib/account/types'

/** Provides account operations for the active session connection. */
export const useAccountStore = defineStore('account', () => {
  const { session, client, connected } = useSessionClient()

  const state = { version: 0 }
  const profile = shallowRef<AccountProfile>()
  const error = shallowRef<string>()

  const profileRead = createSharedRead(async () => {
    const version = ++state.version
    try {
      const next = await client().account().me()
      if (version !== state.version) return
      profile.value = next
      error.value = undefined
    } catch (cause) {
      if (version !== state.version) return
      error.value = errorText(cause)
    }
  })

  watch(() => session.transport, () => {
    profileRead.invalidate()
    state.version++
    profile.value = undefined
    error.value = undefined
  }, { flush: 'sync' })

  const methods = {
    ...bindOperations(() => client().account(), ['changePassword', 'devices', 'me', 'revokeDevice']),
    // Opening settings bypasses the saved snapshot. Only force replaces an outstanding read.
    async load({ cached = true, force = false } = {}) {
      if (!connected.value || (cached && profile.value && !force)) return
      await profileRead.read({ force })
    },
    async update(patch: AccountPatch) {
      profileRead.invalidate()
      const version = ++state.version
      const next = await client().account().update(patch)
      if (version !== state.version) return
      profile.value = next
      error.value = undefined
    }
  }

  return {
    connected,
    profile: profile as Readonly<typeof profile>,
    error: error as Readonly<typeof error>,
    ...methods
  }
})
