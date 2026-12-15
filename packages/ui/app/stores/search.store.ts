import { defineStore } from 'pinia'
import { useSessionStore } from './session.store'
import { useLibraryStore } from './library.store'
import { ArtifactFilter } from '~/lib/library/types'

/** Searches the current workspace, session transcripts and shared artifacts. */
export const useSearchStore = defineStore('search', () => {
  const session = useSessionStore()
  const library = useLibraryStore()
  const methods = {
    async findFiles(id: string, query: string, limit: number) {
      const transport = session.transport
      if (!transport) return []
      return session.whenOpen(id, () => transport.files().search(id, query, limit))
    },
    async findTranscripts(query: string, limit: number) {
      return session.transport?.library().searchTranscripts(query, limit) ?? []
    },
    async findArtifacts(query: string, limit: number) {
      const artifacts = await library.listArtifacts({ filter: ArtifactFilter.ALL, query })
      return artifacts.slice(0, limit)
    }
  }
  return { ...methods }
})
