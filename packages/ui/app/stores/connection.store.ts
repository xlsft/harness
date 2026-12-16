import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'

/** Provides a new version for every active connection and zero while disconnected. */
export const useConnectionStore = defineStore('connection', () => {
  const session = useSessionStore()
  const version = computed(() => session.connectionVersion)
  async function updatePresence(id: string, viewer: string, focused: boolean) {
    try {
      await session.transport?.updateViewerPresence(id, viewer, focused)
    } catch {
      return false
    }
    return true
  }
  return { version, updatePresence }
})
