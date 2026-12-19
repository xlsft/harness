import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { SpeechService } from '~/gen/harness/speech/v1/speech_pb'
import { readonly, ref } from 'vue'
import type { SpeechSettingsPatch } from '~/lib/speech/types'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides speech operations for the active session connection. */
export const useSpeechStore = defineStore('speech', () => {
  const { client, connected } = useSessionClient()

  const settingsVersion = ref<number>(0)
  const methods = {
    async updateSettings(patch: SpeechSettingsPatch) {
      const result = await client().speech().updateSettings(patch)
      settingsVersion.value++
      return result
    },
    ...bindOperations(() => client().rpc(SpeechService), ['setProviderKey', 'clearProviderKey']),
    ...bindOperations(() => client().rpc(AgentService), ['deleteSpeechModel']),
    ...bindOperations(() => client().speech(), [
      'transcribe', 'downloadModel', 'getSettings', 'listLocalModels', 'listProviders', 'listVoices', 'synthesize'
    ])
  }

  return { connected, settingsVersion: readonly(settingsVersion), ...methods }
})
