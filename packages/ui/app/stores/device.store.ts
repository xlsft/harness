import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { BrowserApi } from '~/lib/browser/types'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'

/** Provides device operations for the active session connection. */
export const useDeviceStore = defineStore('device', () => {
  const session = useSessionStore()
  const canRecord = computed<boolean>(() => !!session.transport?.startDemoRecording)
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    async listRecordingApps() {
      return session.transport?.listDemoRecordingApps?.()
    },
    async respondToComputerAccess(id: string, requestId: string, approvedAppIds: string[]) {
      await session.transport?.respondToComputerAccess(id, requestId, approvedAppIds)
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
      await session.transport?.respondToDemoSkillReview?.(id, requestId, answer)
    },
    getComputerUseStatus: (...args: Parameters<SessionTransport['getComputerUseStatus']>) => client().getComputerUseStatus(...args),
    async getDeviceSettings() {
      const source = client()
      await session.refreshDeviceSettings()
      if (source !== session.transport) throw new Error('Not connected')
      return { ...session.deviceSettings }
    },
    getDiagnostics: (...args: Parameters<SessionTransport['getDiagnostics']>) => client().getDiagnostics(...args),
    getSandboxStatus: (...args: Parameters<SessionTransport['getSandboxStatus']>) => client().getSandboxStatus(...args),
    listComputerUseApps: (...args: Parameters<SessionTransport['listComputerUseApps']>) => client().listComputerUseApps(...args),
    listHooks: (...args: Parameters<SessionTransport['listHooks']>) => client().listHooks(...args),
    listRecentFolders: (...args: Parameters<SessionTransport['listRecentFolders']>) => client().listRecentFolders(...args),
    realChrome: (...args: Parameters<BrowserApi['realChrome']>) => session.transport?.browser().realChrome(...args),
    requestComputerUsePermission: (...args: Parameters<SessionTransport['requestComputerUsePermission']>) => client().requestComputerUsePermission(...args),
    revokeSite: (...args: Parameters<BrowserApi['revokeSite']>) => session.transport?.browser().revokeSite(...args),
    runDoctor: (...args: Parameters<SessionTransport['runDoctor']>) => client().runDoctor(...args),
    setComputerUseEnabled: (...args: Parameters<SessionTransport['setComputerUseEnabled']>) => client().setComputerUseEnabled(...args),
    setComputerUseProfile: (...args: Parameters<SessionTransport['setComputerUseProfile']>) => client().setComputerUseProfile(...args),
    setHooksTrust: (...args: Parameters<SessionTransport['setHooksTrust']>) => client().setHooksTrust(...args),
    async refreshModels() {
      if (!session.transport) throw new Error('Not connected')
      await session.refreshModels({ reconcile: false })
    }
  }

  return { connected, canRecord, ...methods }
})
