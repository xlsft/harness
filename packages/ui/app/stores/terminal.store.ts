import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'

/** Opens terminal operations against the session that requested them, even during a tab switch. */
export const useTerminalStore = defineStore('terminal', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)
  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport.terminals()
  }
  const methods = {
    create(sessionId: string, cwd?: string) {
      return session.whenOpen(sessionId, () => client().create({ sessionId, cwd }))
    },
    list(sessionId: string) {
      return session.whenOpen(sessionId, () => client().list(sessionId))
    },
    connect(id: string, ticket?: string) {
      return client().connect(id, ticket)
    },
    async close(id: string) {
      await session.transport?.terminals().kill(id)
    }
  }
  return { connected, ...methods }
})
