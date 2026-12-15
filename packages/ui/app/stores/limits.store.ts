import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'

/** Queries provider limits and saves dated balance estimates on the active connection. */
export const useLimitsStore = defineStore('limits', () => {
  const { session, client } = useSessionClient()
  const methods = {
    async readModel(modelId: string) {
      return (await session.transport?.limits().getProviderLimits({ modelId }))?.model
    },
    async readProvider(id: string) {
      return (await session.transport?.limits().getProviderLimits({ providerIds: [id] }))?.providers[0]
    },
    async saveEstimate(id: string, amount?: number, asOf?: string) {
      return client().limits().setBalanceEstimate(id, amount, asOf)
    }
  }
  return { ...methods }
})
