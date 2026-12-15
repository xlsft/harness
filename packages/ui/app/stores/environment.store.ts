import { defineStore } from 'pinia'
import { useSessionStore } from './session.store'
import type { EnvironmentApi } from '~/lib/environment/types'

/** Manages workspace and environment operations for open sessions. */
export const useEnvironmentStore = defineStore('environment', () => {
  const session = useSessionStore()
  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }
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
    listDirectory: (path: string) => client().listDirectory(path),
    listRecentFolders: () => client().listRecentFolders(),
    listBranches: (path: string) => client().listBranches(path),
    webUrl: async () => (await client().initialize()).webUrl
  }
  return { ...methods }
})
