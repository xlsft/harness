import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { LibraryService } from '~/gen/harness/agent/v1/library_pb'
import { LocalTrackerService } from '~/gen/harness/agent/v1/trackers_pb'
import { ArtifactService } from '~/gen/harness/library/v1/artifacts_pb'
import { KnowledgeService } from '~/gen/harness/library/v1/knowledge_pb'
import { computed } from 'vue'
import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides independent artifact and knowledge queries to concurrent panes. */
export const useLibraryStore = defineStore('library', () => {
  const { session, client: transport } = useSessionClient()
  const client = () => transport().library()

  const methods = {
    serverOnly: computed(() => session.transport?.serverOnly),
    ...bindOperations(client, [
      'listArtifacts', 'artifactUrl', 'setArtifactAccess', 'renameArtifact',
      'createDocument', 'updateDocument'
    ]),
    ...bindOperations(() => transport().rpc(ArtifactService), ['getArtifact', 'openArtifact', 'deleteArtifact']),
    ...bindOperations(() => transport().rpc(KnowledgeService), ['deleteKnowledgeDocument', 'listKnowledgeSources', 'browseKnowledgeSource', 'searchKnowledge', 'getKnowledgeDocument']),
    ...bindOperations(() => transport().rpc(LocalTrackerService), [
      'listAllKnowledgeSources', 'searchAllKnowledge', 'browseKnowledge', 'readKnowledge'
    ]),
    ...bindOperations(() => transport().rpc(LibraryService), ['exportSession']),
    async capturePreview(id: string, number: number) {
      const transport = session.transport
      if (!transport) return
      const library = transport.library()
      const url = await library.artifactUrl(id)
      if (!url || transport !== session.transport) return
      const shot = await transport.rpc(AgentService).captureScreenshot({ url })
      if (transport === session.transport) return library.setArtifactThumbnail(id, number, shot.jpeg)
    },
    async readFile(url: string) {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`The file could not be read (${response.status})`)
      return response.arrayBuffer()
    }
  }
  return { ...methods }
})
