import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides models operations for the active session connection. */
export const useModelsStore = defineStore('models', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().localModels(), [
    'add', 'deleteOllamaModel', 'list', 'pullOllamaModel', 'remove', 'update'
  ])

  return { connected, ...methods }
})
