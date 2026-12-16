import { defineStore } from 'pinia'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import type { AcpAgent, InstallAcpAgentResponse } from '~/gen/harness/agent/v1/acp_pb'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

// Drains a progress stream; resolves with the agent of the final message.
async function finish<T>(stream: AsyncIterable<T>, pick: (m: T) => InstallAcpAgentResponse | undefined, onProgress?: (p: InstallAcpAgentResponse) => void): Promise<AcpAgent> {
  let agent: AcpAgent | undefined
  for await (const m of stream) {
    const p = pick(m)
    if (!p) continue
    onProgress?.(p)
    if (p.done) agent = p.agent
  }
  if (!agent) throw new Error('the client ended the install without a result')
  return agent
}

/** Resolve ACP commands on the active client and consume install and update streams. */
export const useAcpStore = defineStore('acp', () => {
  const { client, connected } = useSessionClient()
  const service = () => client().rpc(AgentService)

  const methods = {
    ...bindOperations(service, ['authenticateAcpAgent']),
    installAgent(agentId: string, onProgress?: (event: InstallAcpAgentResponse) => void) {
      return finish(service().installAcpAgent({ agentId }), event => event, onProgress)
    },
    updateAgent(agentId: string, onProgress?: (event: InstallAcpAgentResponse) => void) {
      return finish(service().updateAcpAgent({ agentId }), event => event.progress, onProgress)
    },
    async uninstallAgent(agentId: string) {
      const { agent } = await service().uninstallAcpAgent({ agentId })
      if (!agent) throw new Error('the client returned no agent')
      return agent
    }
  }

  return { connected, ...methods }
})
