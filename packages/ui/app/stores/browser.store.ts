import { defineStore } from 'pinia'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { RealBrowserService } from '~/gen/harness/agent/v1/real_browser_pb'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Resolve browser commands on the current session and pin live connections to their original host. */
export const useBrowserStore = defineStore('browser', () => {
  const { client } = useSessionClient()
  return {
    ...bindOperations(() => client().browser(), ['open', 'install']),
    ...bindOperations(() => client().rpc(AgentService), [
      'openBrowser', 'closeBrowser', 'clearBrowserData', 'getBrowserAvailability',
      'listPreviewServers', 'getPreviewLogs', 'stopPreviewServer'
    ]),
    ...bindOperations(() => client().rpc(RealBrowserService), [
      'getRealChrome', 'useRealChrome', 'recordBrowser', 'respondToBrowserSite', 'revokeBrowserSite'
    ])
  }
})
