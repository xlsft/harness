import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides hosts operations for the active session connection. */
export const useHostsStore = defineStore('hosts', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().hosts(), [
    'list', 'get', 'getGroup', 'create', 'update', 'remove', 'setAway',
    'listWork', 'start', 'cancel', 'checkMove', 'move', 'keepAttempt', 'discardAttempts',
    'listCloudSessions', 'stopCloudSession'
  ])

  return { connected, ...methods }
})
