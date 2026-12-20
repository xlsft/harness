import { create, type MessageInitShape } from '@bufbuild/protobuf'
import { SubscriptionProviderSchema, type ConnectSubscriptionRequestSchema, type SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import type { PresetView, ProviderDraft } from '~/lib/providers/types'
import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { useAppearance } from '~/composables/settings/useAppearance'
import { resolvePageTheme } from '~/themes/page'
import { useSessionClient } from '~/lib/session/client'
import { openExternal } from '~~/modules/platform/desktop'

const PLAN_ENDPOINTS = new Map([
  ['huggingface', 'https://router.huggingface.co/v1'],
  ['minimax-plan', 'https://api.minimax.io/v1'],
  ['ollama-cloud', 'https://ollama.com/v1']
])

/** Manage subscription connections on the connected device and resolve server key destinations. */
export const useSubscriptionStore = defineStore('subscription', () => {
  const { theme } = useAppearance()
  const { client, session } = useSessionClient()

  const revision = ref<number>(0)
  const unconfirmed = ref<boolean>()

  watch(() => session.transport, () => {
    unconfirmed.value = undefined
  }, { flush: 'sync' })

  async function refresh() {
    revision.value++
    await session.refreshModels({ reconcile: false })
  }

  function callbackHeaders() {
    return { 'X-Harness-Theme': resolvePageTheme(theme.value).toString() }
  }

  async function openAuthorization(url: URL, fallback?: (url: string) => void) {
    try {
      await openExternal(url.href)
    } catch (cause) {
      if (!fallback) throw cause
      fallback(url.href)
    }
  }

  const methods = {
    async serverPlans(presets: PresetView[], signal: AbortSignal) {
      const response = await fetch('/api/subscriptions', { signal })
      if (!response.ok) throw new Error('Subscription discovery failed')
      const options = await response.json()
      const providers = [
        ...presets.filter(preset => preset.billing === 'plan').map(({ id, name, keyUrl }) => ({ id, name, keyUrl })),
        { id: 'huggingface', name: 'Hugging Face', keyUrl: 'https://huggingface.co/settings/tokens' },
        { id: 'minimax-plan', name: 'MiniMax Token Plan', keyUrl: 'https://platform.minimax.io/subscribe/token-plan' },
        { id: 'ollama-cloud', name: 'Ollama Cloud', keyUrl: 'https://ollama.com/settings/keys' }
      ].map(plan => create(SubscriptionProviderSchema, {
        ...plan, oauth: plan.id === 'huggingface' && !!options.huggingface, disabled: !!options.disabled
      }))
      return { providers }
    },
    async authorize(provider: 'huggingface', signal: AbortSignal) {
      const response = await fetch('/api/subscriptions', {
        signal, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider })
      })
      if (!response.ok) throw new Error('Subscription authorization failed')
      const url = new URL((await response.json()).url)
      const endpoint = 'https://huggingface.co/oauth/authorize'
      if (url.origin + url.pathname !== endpoint) throw new Error('Invalid authorization URL')
      if (!signal.aborted) window.location.assign(url.href)
    },
    resolveServer(plan: SubscriptionProvider, presets: PresetView[]): ProviderDraft | undefined {
      const preset = presets.find(item => item.id === plan.id && item.billing === 'plan')
      if (preset) return { scope: 'global', presetId: preset.id }
      const baseUrl = PLAN_ENDPOINTS.get(plan.id)
      if (baseUrl) return { scope: 'global', group: 'llm', name: plan.name, type: 'openai-chat', baseUrl }
    },
    list(signal: AbortSignal) {
      return client().rpc(AgentService).listSubscriptions({}, { signal })
    },
    async add(request: MessageInitShape<typeof ConnectSubscriptionRequestSchema>, signal: AbortSignal, fallback?: (url: string) => void) {
      const source = client()
      for await (const event of source.rpc(AgentService).connectSubscription(request, { signal, headers: request.apiKey === undefined ? callbackHeaders() : undefined })) {
        if (signal.aborted || source !== session.transport) return
        if (event.connected) {
          await refresh()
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
      if (!signal.aborted && source === session.transport) await refresh()
    },
    read(signal: AbortSignal) {
      return client().rpc(AgentService).getChatGptSubscription({}, { signal })
    },
    async connect(signal: AbortSignal, fallback?: (url: string) => void) {
      const source = client()
      unconfirmed.value = undefined
      for await (const event of source.rpc(AgentService).connectChatGpt({}, { signal, headers: callbackHeaders() })) {
        if (signal.aborted || source !== session.transport) return
        if (event.connected) {
          await refresh()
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
      if (!signal.aborted && source === session.transport) {
        unconfirmed.value = result.revocationUnconfirmed || undefined
        await refresh()
      }
      return result
    }
  }

  return {
    revision: revision as Readonly<typeof revision>,
    unconfirmed: unconfirmed as Readonly<typeof unconfirmed>,
    ...methods
  }
})
