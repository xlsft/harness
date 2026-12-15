import { defineStore } from 'pinia'
import { computed, watch } from 'vue'
import { useConnectionStore } from './connection.store'
import { createSharedRead } from '~/lib/sharedRead'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Shares pending tracker reads across issue editors and settings on the active connection. */
export const useTrackersStore = defineStore('trackers', () => {
  const { client, connected } = useSessionClient()
  const connection = useConnectionStore()
  const catalog = createSharedRead(() => client().issues().listConnections())
  watch(() => connection.version, catalog.invalidate, { flush: 'sync' })

  const methods = bindOperations(() => client().issues(), [
    'deleteConnection', 'deleteKnowledgeConnection',
    'listKnowledgeConnections', 'oauthStatus', 'saveConnection', 'saveKnowledgeConnection',
    'startKnowledgeOAuth', 'startOAuth', 'testConnection', 'testKnowledgeConnection'
  ])

  return { connected, connection: computed<number>(() => connection.version), listConnections: catalog.read, ...methods }
})
