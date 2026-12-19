import { defineStore } from 'pinia'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionClient } from '~/lib/session/client'
import { openExternal } from '~~/modules/platform/desktop'

/** Manage the personal ChatGPT registration on the connected device. */
export const useSubscriptionStore = defineStore('subscription', () => {
  const { client, session } = useSessionClient()

  const methods = {
    read(signal: AbortSignal) {
      return client().rpc(AgentService).getChatGptSubscription({}, { signal })
    },
    async connect(signal: AbortSignal, onAuthorize?: (url: string) => void) {
      const source = client()
      for await (const event of source.rpc(AgentService).connectChatGpt({}, { signal })) {
        if (signal.aborted || source !== session.transport) return
        if (event.connected) {
          await session.refreshModels({ reconcile: false })
          return
        }
        const url = new URL(event.authorizationUrl)
        if (url.origin !== 'https://auth.openai.com' || url.pathname !== '/api/accounts/authorize') throw new Error('Invalid authorization URL')
        onAuthorize?.(url.href)
        await openExternal(url.href)
      }
      throw new Error('ChatGPT sign-in ended early')
    },
    async disconnect(signal: AbortSignal) {
      const source = client()
      const result = await source.rpc(AgentService).disconnectChatGpt({}, { signal })
      if (!signal.aborted && source === session.transport) await session.refreshModels({ reconcile: false })
      return result
    }
  }

  return methods
})
