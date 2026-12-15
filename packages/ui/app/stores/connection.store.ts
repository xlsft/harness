import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { useSessionStore } from './session.store'

/** Provides a new version for every active connection and zero while disconnected. */
export const useConnectionStore = defineStore('connection', () => {
  const session = useSessionStore()
  const version = shallowRef<number>(0)
  let sequence = 0
  watch(() => session.transport, (transport) => {
    version.value = transport ? ++sequence : 0
  }, { immediate: true, flush: 'sync' })
  async function updatePresence(id: string, viewer: string, focused: boolean) {
    try {
      await session.transport?.updateViewerPresence(id, viewer, focused)
    } catch {
      return false
    }
    return true
  }
  return { version: version as Readonly<typeof version>, updatePresence }
})
