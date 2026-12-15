import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { AcpApi } from '~/lib/acp/types'

/** Provides acp operations for the active session connection. */
export const useAcpStore = defineStore('acp', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    authenticate: (...args: Parameters<AcpApi['authenticate']>) => client().acp().authenticate(...args),
    installAgent: (...args: Parameters<AcpApi['installAgent']>) => client().acp().installAgent(...args),
    uninstallAgent: (...args: Parameters<AcpApi['uninstallAgent']>) => client().acp().uninstallAgent(...args),
    updateAgent: (...args: Parameters<AcpApi['updateAgent']>) => client().acp().updateAgent(...args)
  }

  return { connected, ...methods }
})
