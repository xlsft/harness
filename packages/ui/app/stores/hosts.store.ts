import { HostsService } from '~/gen/harness/relay/v1/hosts_pb'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useConnectionRead, useSessionClient } from '~/lib/session/client'

/** Provides hosts operations for the active session connection. */
export const useHostsStore = defineStore('hosts', () => {
  const { client, connected } = useSessionClient()

  const personal = useConnectionRead(() => client().hosts().list())
  const directory = useConnectionRead(() => client().hosts().list(true))
  function list(all = false, options?: { force?: boolean }) {
    return all ? directory(options) : personal(options)
  }

  const methods = bindOperations(() => client().hosts(), [
    'get', 'getGroup', 'create', 'update',
    'listWork', 'start', 'cancel', 'checkMove', 'move', 'keepAttempt', 'discardAttempts',
    'listCloudSessions', 'stopCloudSession'
  ])

  return {
    connected, list, ...methods,
    ...bindOperations(() => client().rpc(HostsService), ['deleteAgentHost', 'setAwayHost'])
  }
})
