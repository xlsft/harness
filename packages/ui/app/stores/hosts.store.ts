import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { HostsApi } from '~/lib/hosts/types'

/** Provides hosts operations for the active session connection. */
export const useHostsStore = defineStore('hosts', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    get: (...args: Parameters<HostsApi['get']>) => client().hosts().get(...args),
    getGroup: (...args: Parameters<HostsApi['getGroup']>) => client().hosts().getGroup(...args),
    keepAttempt: (...args: Parameters<HostsApi['keepAttempt']>) => client().hosts().keepAttempt(...args),
    discardAttempts: (...args: Parameters<HostsApi['discardAttempts']>) => client().hosts().discardAttempts(...args),
    move: (...args: Parameters<HostsApi['move']>) => client().hosts().move(...args),
    checkMove: (...args: Parameters<HostsApi['checkMove']>) => client().hosts().checkMove(...args),
    start: (...args: Parameters<HostsApi['start']>) => client().hosts().start(...args),
    cancel: (...args: Parameters<HostsApi['cancel']>) => client().hosts().cancel(...args),
    create: (...args: Parameters<HostsApi['create']>) => client().hosts().create(...args),
    list: (...args: Parameters<HostsApi['list']>) => client().hosts().list(...args),
    listCloudSessions: (...args: Parameters<HostsApi['listCloudSessions']>) => client().hosts().listCloudSessions(...args),
    listWork: (...args: Parameters<HostsApi['listWork']>) => client().hosts().listWork(...args),
    remove: (...args: Parameters<HostsApi['remove']>) => client().hosts().remove(...args),
    setAway: (...args: Parameters<HostsApi['setAway']>) => client().hosts().setAway(...args),
    stopCloudSession: (...args: Parameters<HostsApi['stopCloudSession']>) => client().hosts().stopCloudSession(...args),
    update: (...args: Parameters<HostsApi['update']>) => client().hosts().update(...args)
  }

  return { connected, ...methods }
})
