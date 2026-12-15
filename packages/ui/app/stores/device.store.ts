import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { BrowserApi } from '~/lib/browser/types'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'

/** Provides device operations for the active session connection. */
export const useDeviceStore = defineStore('device', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    getComputerUseStatus: (...args: Parameters<SessionTransport['getComputerUseStatus']>) => client().getComputerUseStatus(...args),
    getDeviceSettings: (...args: Parameters<SessionTransport['getDeviceSettings']>) => client().getDeviceSettings(...args),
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
      const source = client()
      const models = await source.listModels()
      if (source === session.transport) session.models = models
    }
  }

  return { connected, ...methods }
})
