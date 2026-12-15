import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Opens the session browser and manages local recordings and preview servers. */
export const useBrowserStore = defineStore('browser', () => {
  const { client: transport } = useSessionClient()
  const client = () => transport().browser()
  return {
    ...bindOperations(client, [
      'open', 'openUrl', 'close', 'clearData', 'availability', 'install',
      'respondToSite', 'useRealChrome', 'record', 'previewServers', 'previewLogs', 'stopPreview'
    ]),
    realChrome: (id: string) => client().realChrome(id)
  }
})
