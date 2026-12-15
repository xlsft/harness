import { defineStore } from 'pinia'
import type { UserPreferences } from '~~/modules/rpc/runtime/types'
import { useSessionClient } from '~/lib/session/client'

/** Shares concurrent preference reads until the connection changes or an edit begins. */
export const usePreferencesStore = defineStore('preferences', () => {
  const { client, connected } = useSessionClient()
  const state: { pending?: Promise<UserPreferences>, source?: ReturnType<typeof client> } = {}
  const methods = {
    async read() {
      const source = client()
      if (state.pending && state.source === source) return state.pending
      const pending = source.getUserPreferences()
      state.source = source
      state.pending = pending
      try {
        return await pending
      } finally {
        if (pending === state.pending) {
          state.pending = undefined
          state.source = undefined
        }
      }
    },
    async update(patch: Partial<UserPreferences>) {
      state.pending = undefined
      state.source = undefined
      return client().updateUserPreferences(patch)
    }
  }
  return { connected, ...methods }
})
