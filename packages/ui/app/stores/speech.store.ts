import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { SpeechApi } from '~/lib/speech/types'

/** Provides speech operations for the active session connection. */
export const useSpeechStore = defineStore('speech', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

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
