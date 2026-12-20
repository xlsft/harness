import { defineStore } from 'pinia'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionClient } from '~/lib/session/client'

/** Access attempt groups on the active local agent. */
export const useAttemptsStore = defineStore('attempts', () => {
  const { client } = useSessionClient()
  return {
    watchGroup(id: string, signal: AbortSignal) {
      return client().rpc(AgentService).watchAttemptGroup({ id }, { signal })
    },
    keep(groupId: string, index: number, signal: AbortSignal) {
      return client().rpc(AgentService).keepAttempt({ groupId, index }, { signal })
    },
    discard(groupId: string, signal: AbortSignal) {
      return client().rpc(AgentService).discardAttempts({ groupId }, { signal })
    }
  }
})
