import { watch } from 'vue'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { VcsService } from '~/gen/harness/vcs/v1/vcs_pb'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { PullRequestInput } from '~~/modules/rpc/runtime/types'

/** Provides vcs operations for the active session connection. */
export const useVcsStore = defineStore('vcs', () => {
  const { session, client, connected } = useSessionClient()

  const drafts = new Map<string, PullRequestInput>()
  watch(() => session.connectionVersion, () => drafts.clear(), { flush: 'sync' })

  const methods = {
    getPullRequestDraft(key: string) {
      return drafts.get(key)
    },
    setPullRequestDraft(key: string, input?: PullRequestInput) {
      if (input) drafts.set(key, { ...input })
      else drafts.delete(key)
    },
    ...bindOperations(() => client().rpc(AgentService), ['getVcsStatus']),
    ...bindOperations(() => client().rpc(VcsService), [
      'listUserConnections', 'startUserAuth', 'getUserAuthStatus', 'revokeUserAuth',
      'listConnections', 'getGitHubAppManifest', 'putConnection', 'deleteConnection'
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
