import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { SpeechApi } from '~/lib/speech/types'

/** Provides speech operations for the active session connection. */
export const useSpeechStore = defineStore('speech', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    transcribe: (...args: Parameters<SpeechApi['transcribe']>) => client().speech().transcribe(...args),
    clearProviderKey: (...args: Parameters<SpeechApi['clearProviderKey']>) => client().speech().clearProviderKey(...args),
    deleteModel: (...args: Parameters<SpeechApi['deleteModel']>) => client().speech().deleteModel(...args),
    downloadModel: (...args: Parameters<SpeechApi['downloadModel']>) => client().speech().downloadModel(...args),
    getSettings: (...args: Parameters<SpeechApi['getSettings']>) => client().speech().getSettings(...args),
    listLocalModels: (...args: Parameters<SpeechApi['listLocalModels']>) => client().speech().listLocalModels(...args),
    listProviders: (...args: Parameters<SpeechApi['listProviders']>) => client().speech().listProviders(...args),
    listVoices: (...args: Parameters<SpeechApi['listVoices']>) => client().speech().listVoices(...args),
    setProviderKey: (...args: Parameters<SpeechApi['setProviderKey']>) => client().speech().setProviderKey(...args),
    synthesize: (...args: Parameters<SpeechApi['synthesize']>) => client().speech().synthesize(...args),
    updateSettings: (...args: Parameters<SpeechApi['updateSettings']>) => client().speech().updateSettings(...args)
  }

  return { connected, ...methods }
})
