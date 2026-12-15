import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { LocalModelsApi } from '~~/modules/rpc/runtime/localModels'

/** Provides models operations for the active session connection. */
export const useModelsStore = defineStore('models', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    add: (...args: Parameters<LocalModelsApi['add']>) => client().localModels().add(...args),
    deleteOllamaModel: (...args: Parameters<LocalModelsApi['deleteOllamaModel']>) => client().localModels().deleteOllamaModel(...args),
    list: (...args: Parameters<LocalModelsApi['list']>) => client().localModels().list(...args),
    pullOllamaModel: (...args: Parameters<LocalModelsApi['pullOllamaModel']>) => client().localModels().pullOllamaModel(...args),
    remove: (...args: Parameters<LocalModelsApi['remove']>) => client().localModels().remove(...args),
    update: (...args: Parameters<LocalModelsApi['update']>) => client().localModels().update(...args)
  }

  return { connected, ...methods }
})
