import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { AcpApi } from '~/lib/acp/types'

/** Provides acp operations for the active session connection. */
export const useAcpStore = defineStore('acp', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    authenticate: (...args: Parameters<AcpApi['authenticate']>) => client().acp().authenticate(...args),
    installAgent: (...args: Parameters<AcpApi['installAgent']>) => client().acp().installAgent(...args),
    uninstallAgent: (...args: Parameters<AcpApi['uninstallAgent']>) => client().acp().uninstallAgent(...args),
    updateAgent: (...args: Parameters<AcpApi['updateAgent']>) => client().acp().updateAgent(...args)
  }

  return { connected, ...methods }
})
