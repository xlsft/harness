import { tt } from '~~/modules/locales/runtime'
import { defineStore } from 'pinia'
import { useEnvironmentStore } from '~/stores/environment.store'
import { computed } from 'vue'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides device operations for the active session connection. */
export const useDeviceStore = defineStore('device', () => {
  const { session, client, connected } = useSessionClient()
  const environment = useEnvironmentStore()
  const canRecord = computed<boolean>(() => !!session.transport?.startDemoRecording)

  const methods = {
    ...bindOperations(client, [
      'getComputerUseStatus', 'getDiagnostics', 'getSandboxStatus', 'listComputerUseApps',
      'listHooks', 'requestComputerUsePermission', 'runDoctor',
      'setComputerUseEnabled', 'setComputerUseProfile', 'setHooksTrust'
    ]),
    listRecentFolders: environment.listRecentFolders,
    async listRecordingApps() {
      return session.transport?.listDemoRecordingApps?.()
    },
    async respondToComputerAccess(id: string, requestId: string, approvedAppIds: string[]) {
      await client(tt('Not connected')).respondToComputerAccess(id, requestId, approvedAppIds)
    },

    async stopComputerUse(id: string) {
      await session.transport?.stopComputerUse(id)
    },
    async startDemoRecording(id: string, appIds: string[]) {
      await session.transport?.startDemoRecording?.(id, appIds)
    },
    async stopDemoRecording(id: string, discard = false) {
      await session.transport?.stopDemoRecording?.(id, discard)
    },
    async respondToDemoSkillReview(id: string, requestId: string, answer: { save: boolean, content: string, scope: 'project' | 'personal', note: string }) {
      const source = client(tt('Not connected'))
      if (!source.respondToDemoSkillReview) throw new Error(tt('This client cannot review recorded skills.'))
      await source.respondToDemoSkillReview(id, requestId, answer)
    },
    async getDeviceSettings() {
      const source = client()
      await session.refreshDeviceSettings()
      if (source !== session.transport) throw new Error('Not connected')
      return { ...session.deviceSettings }
    },
    async refreshModels() {
      client()
      await session.refreshModels({ reconcile: false })
    }
  }

  return { connected, canRecord, ...methods }
})
