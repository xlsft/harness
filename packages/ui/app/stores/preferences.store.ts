import { watch } from 'vue'
import { defineStore } from 'pinia'
import { createSharedRead } from '~/lib/sharedRead'
import type { UserPreferences } from '~~/modules/rpc/runtime/types'
import { useSessionClient } from '~/lib/session/client'

/** Shares concurrent preference reads until the connection changes or an edit begins. */
export const usePreferencesStore = defineStore('preferences', () => {
  const { session, client, connected } = useSessionClient()
  const preferences = createSharedRead(() => client().getUserPreferences())
  watch(() => session.transport, preferences.invalidate, { flush: 'sync' })

  const methods = {
    read: preferences.read,
    async update(patch: Partial<UserPreferences>) {
      preferences.invalidate()
      return client().updateUserPreferences(patch)
    }
  }
  return { connected, ...methods }
})
