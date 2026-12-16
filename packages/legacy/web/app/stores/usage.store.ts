import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'

/** Provides usage operations for the active session connection. */
export const useUsageStore = defineStore('usage', () => {
  const { client, connected } = useSessionClient()

  const methods = bindOperations(() => client().usage(), ['getMyUsage', 'getUsage'])

  return { connected, ...methods }
})
