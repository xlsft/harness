import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useConnectionStore } from './connection.store'
import { bindOperations } from '~/lib/operations'
import { useConnectionRead, useSessionClient } from '~/lib/session/client'

/** Shares pending tracker reads across issue editors and settings on the active connection. */
export const useTrackersStore = defineStore('trackers', () => {
  const { client, connected } = useSessionClient()
  const connection = useConnectionStore()
  const listConnections = useConnectionRead(() => client().issues().listConnections())
  const listKnowledgeConnections = useConnectionRead(() => client().issues().listKnowledgeConnections())

  const methods = bindOperations(() => client().issues(), [
    'deleteConnection', 'deleteKnowledgeConnection',
    'oauthStatus', 'saveConnection', 'saveKnowledgeConnection',
    'startKnowledgeOAuth', 'startOAuth', 'testConnection', 'testKnowledgeConnection'
  ])

  return { connected, connection: computed<number>(() => connection.version), listConnections, listKnowledgeConnections, ...methods }
})
