import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { PullRequestInput } from '~~/modules/rpc/runtime/types'
import type { VcsApi } from '~/lib/vcs/types'

/** Provides vcs operations for the active session connection. */
export const useVcsStore = defineStore('vcs', () => {
  const { session, client, connected } = useSessionClient()

  const methods = {
    async setPrMonitor(id: string, on: boolean) {
      await session.transport?.setPrMonitor(id, on)
    },

    async draftPullRequest(id: string) {
      return client('not connected to a client').draftPullRequest(id)
    },

    async createPullRequest(id: string, input: PullRequestInput) {
      return client('not connected to a client').createPullRequest(id, input)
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
