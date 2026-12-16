import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { LibraryApi } from '~/lib/library/types'

/** Provides memory operations for the active session connection. */
export const useMemoryStore = defineStore('memory', () => {
  const { session, connected } = useSessionClient()

  const methods = {
    deleteMemory: (...args: Parameters<LibraryApi['deleteMemory']>) => session.transport?.library().deleteMemory(...args),
    listMemory: (...args: Parameters<LibraryApi['listMemory']>) => session.transport?.library().listMemory(...args),
    saveMemory: (...args: Parameters<LibraryApi['saveMemory']>) => session.transport?.library().saveMemory(...args)
  }

  return { connected, ...methods }
})
