import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { LibraryApi } from '~/lib/library/types'

/** Provides memory operations for the active session connection. */
export const useMemoryStore = defineStore('memory', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  const methods = {
    deleteMemory: (...args: Parameters<LibraryApi['deleteMemory']>) => session.transport?.library().deleteMemory(...args),
    listMemory: (...args: Parameters<LibraryApi['listMemory']>) => session.transport?.library().listMemory(...args),
    saveMemory: (...args: Parameters<LibraryApi['saveMemory']>) => session.transport?.library().saveMemory(...args)
  }

  return { connected, ...methods }
})
