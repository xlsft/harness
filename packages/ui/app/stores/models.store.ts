import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { LocalModelsApi } from '~~/modules/rpc/runtime/localModels'

/** Provides models operations for the active session connection. */
export const useModelsStore = defineStore('models', () => {
  const { client, connected } = useSessionClient()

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
