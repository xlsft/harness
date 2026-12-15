import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides acp operations for the active session connection. */
export const useAcpStore = defineStore('acp', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().acp(), [
    'authenticate', 'installAgent', 'uninstallAgent', 'updateAgent'
  ])

  return { connected, ...methods }
})
