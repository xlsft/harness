import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { PullRequestInput } from '~~/modules/rpc/runtime/types'

/** Provides vcs operations for the active session connection. */
export const useVcsStore = defineStore('vcs', () => {
  const { session, client, connected } = useSessionClient()

  const methods = {
    ...bindOperations(() => client().vcs(), [
      'authStatus', 'clis', 'connections', 'deleteConnection', 'gitHubManifest', 'putGitLab',
      'revokeAuth', 'startAuth', 'userConnections'
    ]),
    async setPrMonitor(id: string, on: boolean) {
      await session.transport?.setPrMonitor(id, on)
    },

    async draftPullRequest(id: string) {
      return client('not connected to a client').draftPullRequest(id)
    },

    async createPullRequest(id: string, input: PullRequestInput) {
      return client('not connected to a client').createPullRequest(id, input)
    }
  }

  return { connected, ...methods }
})
