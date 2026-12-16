import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { defineStore } from 'pinia'
import { useConnectionRead, useSessionClient } from '~/lib/session/client'
import { environmentMessage, environmentUpdate, environmentView, folderInfoView, parseErrorOf } from '~/lib/environment/fields'
import type { EnvironmentDraft, EnvironmentOptions } from '~/lib/environment/types'

/** Manages workspace and environment operations for open sessions. */
export const useEnvironmentStore = defineStore('environment', () => {
  const { session, client } = useSessionClient()
  const agent = () => client().rpc(AgentService)
  const listRecentFolders = useConnectionRead(async () => (await agent().listRecentFolders({})).folders)

  const methods = {
    load(id: string) {
      const source = agent()
      return session.whenOpen(id, async () => environmentView((await source.getEnvironment({ sessionId: id })).environment))
    },
    async changeFolder(id: string, path: string) {
      const version = session.connectionVersion
      const result = await agent().setSessionFolder({ sessionId: id, cwd: path })
      if (!result.session) throw new Error('the client returned no session')
      if (version === session.connectionVersion) session.reopen(result.session)
    },
    async addDirectory(id: string, path: string) {
      return environmentUpdate(await agent().addSessionDirectory({ sessionId: id, path }))
    },
    async update(draft: EnvironmentDraft, options: EnvironmentOptions = {}) {
      try {
        const result = await agent().updateEnvironment({
          environment: environmentMessage(draft),
          sessionId: options.sessionId ?? '',
          validateOnly: options.validateOnly ?? false
        })
        return environmentUpdate(result)
      } catch (cause) {
        throw parseErrorOf(cause)
      }
    },
    async folderInfo(path: string) {
      return folderInfoView(await agent().getFolderInfo({ path }))
    },
    listDirectory: (path: string) => agent().listDirectory({ path }),
    listRecentFolders,
    listBranches: (cwd: string) => agent().listBranches({ cwd }),
    webUrl: async () => (await client().initialize()).webUrl
  }
  return { ...methods }
})
