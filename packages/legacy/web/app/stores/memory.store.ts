import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { LibraryApi } from '~/lib/library/types'

/** Provides memory operations for the active session connection. */
export const useMemoryStore = defineStore('memory', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    deleteMemory: (...args: Parameters<LibraryApi['deleteMemory']>) => client().library().deleteMemory(...args),
    listMemory: (...args: Parameters<LibraryApi['listMemory']>) => client().library().listMemory(...args),
    saveMemory: (...args: Parameters<LibraryApi['saveMemory']>) => client().library().saveMemory(...args)
  }

  return { connected, ...methods }
})
