import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { defineStore } from 'pinia'
import { useConnectionRead, useSessionClient } from '~/lib/session/client'
import type { EnvironmentApi } from '~/lib/environment/types'

/** Manages workspace and environment operations for open sessions. */
export const useEnvironmentStore = defineStore('environment', () => {
  const { session, client } = useSessionClient()
  const agent = () => client().rpc(AgentService)
  const listRecentFolders = useConnectionRead(async () => (await agent().listRecentFolders({})).folders)

  const methods = {
    load(id: string) {
      const environment = client().environment()
      return session.whenOpen(id, () => environment.get({ sessionId: id }))
    },
    async changeFolder(id: string, path: string) {
      const transport = client()
      const result = await transport.environment().setSessionFolder(id, path)
      if (transport === session.transport) session.reopen(result)
    },
    addDirectory: (id: string, path: string) => client().environment().addSessionDirectory(id, path),
    update: (...args: Parameters<EnvironmentApi['update']>) => client().environment().update(...args),
    folderInfo: (path: string) => client().environment().folderInfo(path),
    listDirectory: (path: string) => agent().listDirectory({ path }),
    listRecentFolders,
    listBranches: (cwd: string) => agent().listBranches({ cwd }),
    webUrl: async () => (await client().initialize()).webUrl
  }
  return { ...methods }
})
