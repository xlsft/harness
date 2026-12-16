import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'

/** Provides imports operations for the active session connection. */
export const useImportsStore = defineStore('imports', () => {
  const { client, connected } = useSessionClient()

  const claude = bindOperations(() => client().claudeImport(), ['scan', 'run'])
  const project = bindOperations(() => client().projectImport(), ['scan', 'run'])
  const methods = {
    ...bindOperations(() => client().importSources(), ['list', 'run', 'scan']),
    ...bindOperations(() => client().rpc(AgentService), ['dismissProjectImport']),
    runClaude: claude.run,
    scanClaude: claude.scan,
    runProject: project.run,
    scanProject: project.scan
  }

  return { connected, ...methods }
})
