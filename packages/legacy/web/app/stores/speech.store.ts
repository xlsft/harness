import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { SpeechService } from '~/gen/harness/speech/v1/speech_pb'
import { onScopeDispose, readonly, ref, watch } from 'vue'
import type { DownloadHandle, SpeechSettingsPatch } from '~/lib/speech/types'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides speech operations for the active session connection. */
export const useSpeechStore = defineStore('speech', () => {
  const { session, client, connected } = useSessionClient()
  // A download belongs to its machine, not to a particular visit to Settings.
  const downloads = new Map<string, DownloadHandle>()
  const progress = ref<Map<string, number>>(new Map())

  function detach() {
    for (const handle of downloads.values()) handle.cancel()
    downloads.clear()
    progress.value = new Map()
  }
  watch(() => session.transport, detach, { flush: 'sync' })
  onScopeDispose(detach)

  async function installModel(id: string) {
    const existing = downloads.get(id)
    if (existing) return existing.done
    const current = progress.value
    current.set(id, 0)
    try {
      const handle = client().speech().downloadModel(id, (got, total) => {
        current.set(id, total ? Math.round(got / total * 100) : 0)
      })
      downloads.set(id, handle)
      return await handle.done
    } finally {
      current.delete(id)
      if (current === progress.value) downloads.delete(id)
    }
  }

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

  return { connected, installModel, progress: readonly(progress), settingsVersion: readonly(settingsVersion), ...methods }
})
