import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { UsageApi } from '~/lib/usage/types'

/** Provides usage operations for the active session connection. */
export const useUsageStore = defineStore('usage', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    getMyUsage: (...args: Parameters<UsageApi['getMyUsage']>) => client().usage().getMyUsage(...args),
    getUsage: (...args: Parameters<UsageApi['getUsage']>) => client().usage().getUsage(...args)
  }

  return { connected, ...methods }
})
