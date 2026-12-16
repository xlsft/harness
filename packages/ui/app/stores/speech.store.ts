import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { SpeechService } from '~/gen/harness/speech/v1/speech_pb'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides speech operations for the active session connection. */
export const useSpeechStore = defineStore('speech', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    ...bindOperations(() => client().rpc(SpeechService), ['setProviderKey', 'clearProviderKey']),
    ...bindOperations(() => client().rpc(AgentService), ['deleteSpeechModel']),
    ...bindOperations(() => client().speech(), [
      'transcribe', 'downloadModel', 'getSettings', 'listLocalModels', 'listProviders', 'listVoices', 'synthesize', 'updateSettings'
    ])
  }

  return { connected, ...methods }
})
