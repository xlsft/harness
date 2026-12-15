import { watch } from 'vue'
import { defineStore } from 'pinia'
import type { UserPreferences } from '~~/modules/rpc/runtime/types'
import { useSessionClient } from '~/lib/session/client'

/** Shares concurrent preference reads until the connection changes or an edit begins. */
export const usePreferencesStore = defineStore('preferences', () => {
  const { session, client, connected } = useSessionClient()
  let pending: Promise<UserPreferences> | undefined
  watch(() => session.transport, () => {
    pending = undefined
  }, { flush: 'sync' })

  const methods = {
    async read() {
      if (pending) return pending
      const current = client().getUserPreferences()
      pending = current
      try {
        return await current
      } finally {
        if (pending === current) pending = undefined
      }
    },
    async update(patch: Partial<UserPreferences>) {
      pending = undefined
      return client().updateUserPreferences(patch)
    }
  }
  return { connected, ...methods }
})
