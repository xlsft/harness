import { defineStore } from 'pinia'
import { computed, watch } from 'vue'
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
  function monitorServer(report: (offline: boolean) => void) {
    return watch(() => session.transport, (client, _, cleanup) => {
      report(false)
      const stop = client?.monitorServer?.(report)
      if (stop) cleanup(stop)
    }, { immediate: true, flush: 'sync' })
  }
  return { version, updatePresence, monitorServer }
})
