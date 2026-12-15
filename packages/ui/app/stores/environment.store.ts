import { defineStore } from 'pinia'
import { watch } from 'vue'
import { createSharedRead } from '~/lib/sharedRead'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionClient } from '~/lib/session/client'
import type { EnvironmentApi } from '~/lib/environment/types'

/** Manages workspace and environment operations for open sessions. */
export const useEnvironmentStore = defineStore('environment', () => {
  const { session, client } = useSessionClient()
  const connection = useConnectionStore()
  const recentFolders = createSharedRead(async () => {
    const version = connection.version
    const folders = await client().listRecentFolders()
    if (version !== connection.version) throw new Error('Not connected')
    return folders
  })
  watch(() => connection.version, recentFolders.invalidate, { flush: 'sync' })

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
    listRecentFolders: recentFolders.read,
    listBranches: (path: string) => client().listBranches(path),
    webUrl: async () => (await client().initialize()).webUrl
  }
  return { ...methods }
})
