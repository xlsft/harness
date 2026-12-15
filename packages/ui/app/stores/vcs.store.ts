import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { PullRequestInput } from '~~/modules/rpc/runtime/types'
import type { VcsApi } from '~/lib/vcs/types'

/** Provides vcs operations for the active session connection. */
export const useVcsStore = defineStore('vcs', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    async setPrMonitor(id: string, on: boolean) {
      await session.transport?.setPrMonitor(id, on)
    },

    async draftPullRequest(id: string) {
      if (!session.transport) throw new Error('not connected to a client')
      return session.transport.draftPullRequest(id)
    },

    async createPullRequest(id: string, input: PullRequestInput) {
      if (!session.transport) throw new Error('not connected to a client')
      return session.transport.createPullRequest(id, input)
    },
    authStatus: (...args: Parameters<VcsApi['authStatus']>) => client().vcs().authStatus(...args),
    clis: (...args: Parameters<VcsApi['clis']>) => client().vcs().clis(...args),
    connections: (...args: Parameters<VcsApi['connections']>) => client().vcs().connections(...args),
    deleteConnection: (...args: Parameters<VcsApi['deleteConnection']>) => client().vcs().deleteConnection(...args),
    gitHubManifest: (...args: Parameters<VcsApi['gitHubManifest']>) => client().vcs().gitHubManifest(...args),
    putGitLab: (...args: Parameters<VcsApi['putGitLab']>) => client().vcs().putGitLab(...args),
    revokeAuth: (...args: Parameters<VcsApi['revokeAuth']>) => client().vcs().revokeAuth(...args),
    startAuth: (...args: Parameters<VcsApi['startAuth']>) => client().vcs().startAuth(...args),
    userConnections: (...args: Parameters<VcsApi['userConnections']>) => client().vcs().userConnections(...args)
  }

  return { connected, ...methods }
})
