import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides speech operations for the active session connection. */
export const useSpeechStore = defineStore('speech', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().speech(), [
    'transcribe', 'clearProviderKey', 'deleteModel', 'downloadModel', 'getSettings',
    'listLocalModels', 'listProviders', 'listVoices', 'setProviderKey', 'synthesize',
    'updateSettings'
  ])

  return { connected, ...methods }
})
