import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'
import type { UsageApi } from '~/lib/usage/types'

/** Provides usage operations for the active session connection. */
export const useUsageStore = defineStore('usage', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    getMyUsage: (...args: Parameters<UsageApi['getMyUsage']>) => client().usage().getMyUsage(...args),
    getUsage: (...args: Parameters<UsageApi['getUsage']>) => client().usage().getUsage(...args)
  }

  return { connected, ...methods }
})
