import { defineStore } from 'pinia'
import { computed } from 'vue'
import type { UserPreferences } from '~~/modules/rpc/runtime/types'
import { useSessionStore } from './session.store'

/** Shares concurrent preference reads until the connection changes or an edit begins. */
export const usePreferencesStore = defineStore('preferences', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)
  const state: { pending?: Promise<UserPreferences>, source?: typeof session.transport } = {}
  const methods = {
    async read() {
      const source = session.transport
      if (!source) throw new Error('Not connected')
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
      if (!session.transport) throw new Error('Not connected')
      return session.transport.updateUserPreferences(patch)
    }
  }
  return { connected, ...methods }
})
