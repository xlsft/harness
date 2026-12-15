import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { LibraryApi } from '~/lib/library/types'

/** Provides independent artifact and knowledge queries to concurrent panes. */
export const useLibraryStore = defineStore('library', () => {
  const { session, client: transport } = useSessionClient()
  const client = () => transport().library()

  const methods = {
    exportSession: (...args: Parameters<LibraryApi['exportSession']>) => client().exportSession(...args),
    async capturePreview(id: string, number: number) {
      const transport = session.transport
      if (!transport) return
      const library = transport.library()
      const url = await library.artifactUrl(id)
      if (!url || transport !== session.transport) return
      const shot = await transport.browser().captureScreenshot(url)
      if (transport === session.transport) return library.setArtifactThumbnail(id, number, shot.jpeg)
    },
    async readFile(url: string) {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`The file could not be read (${response.status})`)
      return response.arrayBuffer()
    },
    listArtifacts: (query: Parameters<LibraryApi['listArtifacts']>[0]) => client().listArtifacts(query),
    getArtifact: (id: string, version: number) => client().getArtifact(id, version),
    artifactUrl: (id: string, options?: Parameters<LibraryApi['artifactUrl']>[1]) => client().artifactUrl(id, options),
    setArtifactAccess: (...args: Parameters<LibraryApi['setArtifactAccess']>) => client().setArtifactAccess(...args),
    renameArtifact: (id: string, title: string) => client().renameArtifact(id, title),
    deleteArtifact: (id: string) => client().deleteArtifact(id),
    listSources: () => client().listSources(),
    searchKnowledge: (query: string) => client().searchKnowledge(query),
    browseSource: (id: string, parent: string) => client().browseSource(id, parent),
    readDocument: (id: string) => client().readDocument(id),
    createDocument: (input: Parameters<LibraryApi['createDocument']>[0]) => client().createDocument(input),
    updateDocument: (...args: Parameters<LibraryApi['updateDocument']>) => client().updateDocument(...args),
    deleteDocument: (id: string) => client().deleteDocument(id)
  }
  return { ...methods }
})
