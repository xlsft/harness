import { errorText } from '~/lib/error'
import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { createSharedRead } from '~/lib/sharedRead'
import { bindOperations } from '~/lib/operations'
import { useConnectionStore } from './connection.store'
import { useSessionClient } from '~/lib/session/client'
import type { AccountPatch, AccountProfile } from '~/lib/account/types'

/** Provides account operations for the active session connection. */
export const useAccountStore = defineStore('account', () => {
  const { client, connected } = useSessionClient()
  const connection = useConnectionStore()

  const state = { read: 0, edit: 0 }
  const profile = shallowRef<AccountProfile>()
  const error = shallowRef<string>()

  const profileRead = createSharedRead(async () => {
    const version = ++state.read
    try {
      const next = await client().account().me()
      if (version !== state.read) return
      profile.value = next
      error.value = undefined
    } catch (cause) {
      if (version !== state.read) return
      error.value = errorText(cause)
    }
  })

  function invalidateReads() {
    profileRead.invalidate()
    state.read++
  }

  // Invalidate on the same version the profile panel watches, before it starts its next read.
  watch(() => connection.version, () => {
    invalidateReads()
    state.edit++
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
      invalidateReads()
      const edit = ++state.edit
      const next = await client().account().update(patch)
      if (edit !== state.edit) return
      // Reopening settings during a write can start another pre-edit read.
      invalidateReads()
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
