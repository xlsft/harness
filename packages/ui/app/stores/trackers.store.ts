import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useConnectionStore } from './connection.store'
import { useSessionStore } from './session.store'
import type { IssuesApi } from '~/lib/issues/types'

/** Provides trackers operations for the active session connection. */
export const useTrackersStore = defineStore('trackers', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)
  const connection = useConnectionStore()

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    deleteConnection: (...args: Parameters<IssuesApi['deleteConnection']>) => client().issues().deleteConnection(...args),
    deleteKnowledgeConnection: (...args: Parameters<IssuesApi['deleteKnowledgeConnection']>) => client().issues().deleteKnowledgeConnection(...args),
    listConnections: (...args: Parameters<IssuesApi['listConnections']>) => client().issues().listConnections(...args),
    listKnowledgeConnections: (...args: Parameters<IssuesApi['listKnowledgeConnections']>) => client().issues().listKnowledgeConnections(...args),
    oauthStatus: (...args: Parameters<IssuesApi['oauthStatus']>) => client().issues().oauthStatus(...args),
    saveConnection: (...args: Parameters<IssuesApi['saveConnection']>) => client().issues().saveConnection(...args),
    saveKnowledgeConnection: (...args: Parameters<IssuesApi['saveKnowledgeConnection']>) => client().issues().saveKnowledgeConnection(...args),
    startKnowledgeOAuth: (...args: Parameters<IssuesApi['startKnowledgeOAuth']>) => client().issues().startKnowledgeOAuth(...args),
    startOAuth: (...args: Parameters<IssuesApi['startOAuth']>) => client().issues().startOAuth(...args),
    testConnection: (...args: Parameters<IssuesApi['testConnection']>) => client().issues().testConnection(...args),
    testKnowledgeConnection: (...args: Parameters<IssuesApi['testKnowledgeConnection']>) => client().issues().testKnowledgeConnection(...args)
  }

  return { connected, connection: computed<number>(() => connection.version), ...methods }
})
