import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { bindOperations } from '~/lib/operations'
import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'

/** Opens terminal operations against the session that requested them, even during a tab switch. */
export const useTerminalStore = defineStore('terminal', () => {
  const { session, client, connected } = useSessionClient()
  const agent = () => client().rpc(AgentService)
  const methods = {
    ...bindOperations(agent, ['killTerminal', 'resizeTerminal']),
    ...bindOperations(() => client().terminals(), ['connect']),
    create(sessionId: string, cwd?: string) {
      const source = agent()
      return session.whenOpen(sessionId, async () => {
        const response = await source.createTerminal({ sessionId, cwd })
        if (!response.terminal) throw new Error('the client returned no terminal')
        return response
      })
    },
    list(sessionId: string) {
      const source = agent()
      return session.whenOpen(sessionId, async () => (await source.listTerminals({ sessionId })).terminals)
    }
  }
  return { connected, ...methods }
})
