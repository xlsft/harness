import type { MessageInitShape } from '@bufbuild/protobuf'
import type { ConnectSubscriptionRequestSchema } from '~/gen/harness/agent/v1/localmodels_pb'
import { defineStore } from 'pinia'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { useSessionClient } from '~/lib/session/client'
import { openExternal } from '~~/modules/platform/desktop'

/** Manage the personal ChatGPT registration on the connected device. */
export const useSubscriptionStore = defineStore('subscription', () => {
  const { client, session } = useSessionClient()

  async function openAuthorization(url: URL, fallback?: (url: string) => void) {
    try {
      await openExternal(url.href)
    } catch (cause) {
      if (!fallback) throw cause
      fallback(url.href)
    }
  }

  const methods = {
    list(signal: AbortSignal) {
      return client().rpc(AgentService).listSubscriptions({}, { signal })
    },
    async add(request: MessageInitShape<typeof ConnectSubscriptionRequestSchema>, signal: AbortSignal, fallback: (url: string) => void) {
      const source = client()
      for await (const event of source.rpc(AgentService).connectSubscription(request, { signal })) {
        if (signal.aborted || source !== session.transport) return
        if (event.connected) {
          await session.refreshModels({ reconcile: false })
          return
        }
        const url = new URL(event.authorizationUrl)
        if (request.providerId !== 'huggingface' || url.origin !== 'https://huggingface.co' || url.pathname !== '/oauth/authorize') throw new Error('Invalid authorization URL')
        await openAuthorization(url, fallback)
      }
      throw new Error('Subscription connection ended early')
    },
    async remove(providerId: string, signal: AbortSignal) {
      const source = client()
      await source.rpc(AgentService).disconnectSubscription({ providerId }, { signal })
      if (!signal.aborted && source === session.transport) await session.refreshModels({ reconcile: false })
    },
    read(signal: AbortSignal) {
      return client().rpc(AgentService).getChatGptSubscription({}, { signal })
    },
    async connect(signal: AbortSignal, fallback?: (url: string) => void) {
      const source = client()
      for await (const event of source.rpc(AgentService).connectChatGpt({}, { signal })) {
        if (signal.aborted || source !== session.transport) return
        if (event.connected) {
          await session.refreshModels({ reconcile: false })
          return
        }
        const url = new URL(event.authorizationUrl)
        if (url.origin !== 'https://auth.openai.com' || url.pathname !== '/api/accounts/authorize') throw new Error('Invalid authorization URL')
        await openAuthorization(url, fallback)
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
