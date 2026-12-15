import { defineStore } from 'pinia'
import { useSessionStore } from './session.store'
import type { BrowserApi } from '~/lib/browser/types'

/** Opens the session browser and manages local recordings and preview servers. */
export const useBrowserStore = defineStore('browser', () => {
  const session = useSessionStore()
  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport.browser()
  }
  const methods = {
    openUrl: (id: string, url: string) => client().openUrl(id, url),
    respondToSite: (...args: Parameters<BrowserApi['respondToSite']>) => client().respondToSite(...args),
    availability: () => client().availability(),
    realChrome: (id: string) => client().realChrome(id),
    useRealChrome: (id: string, on: boolean) => client().useRealChrome(id, on),
    record: (id: string, on: boolean) => client().record(id, on),
    open: (...args: Parameters<BrowserApi['open']>) => client().open(...args),
    install: (...args: Parameters<BrowserApi['install']>) => client().install(...args),
    clearData: (id: string) => client().clearData(id),
    close: (id: string) => client().close(id),
    previewServers: (id: string) => client().previewServers(id),
    previewLogs: (...args: Parameters<BrowserApi['previewLogs']>) => client().previewLogs(...args),
    stopPreview: (id: string, server: string) => client().stopPreview(id, server)
  }
  return { ...methods }
})
