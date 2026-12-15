import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useConnectionStore } from './connection.store'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides trackers operations for the active session connection. */
export const useTrackersStore = defineStore('trackers', () => {
  const { client, connected } = useSessionClient()
  const connection = useConnectionStore()

  const methods = bindOperations(() => client().issues(), [
    'deleteConnection', 'deleteKnowledgeConnection', 'listConnections',
    'listKnowledgeConnections', 'oauthStatus', 'saveConnection', 'saveKnowledgeConnection',
    'startKnowledgeOAuth', 'startOAuth', 'testConnection', 'testKnowledgeConnection'
  ])

  return { connected, connection: computed<number>(() => connection.version), ...methods }
})
