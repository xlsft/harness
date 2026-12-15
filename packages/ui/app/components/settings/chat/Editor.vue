<script setup lang="ts">
import { errorText } from '~/lib/error'
import type { ChatAppInput, ChatAppView, ChatKind } from '~/lib/remote/types'

type AppDraft = Required<Omit<ChatAppInput, 'provider'>>

const props = defineProps<{ provider: ChatKind }>()
const remoteStore = useRemoteStore()
const app = ref<ChatAppView>()
const form = ref<AppDraft>({ botToken: '', signingSecret: '', enabled: true, matchByEmail: true, delivery: 'auto' })
const state = ref<{ error?: string, pending?: 'save' | 'remove', saved?: boolean }>({})

function show(value: ChatAppView) {
  app.value = value
  form.value = {
    enabled: value.configured ? value.enabled : true,
    delivery: value.delivery,
    matchByEmail: value.matchByEmail,
    botToken: '',
    signingSecret: ''
  }
}

async function refresh() {
  try {
    show(await remoteStore.chatApp(props.provider))
  } catch (e) {
    state.value.error = errorText(e)
  }
}

async function save() {
  if (state.value.pending) return
  state.value = { pending: 'save' }
  const { botToken, signingSecret, enabled, matchByEmail, delivery } = form.value
  try {
    show(await remoteStore.putChatApp({
      provider: props.provider,
      enabled,
      botToken: botToken.trim() || undefined,
      ...(props.provider === 'slack'
        ? { matchByEmail, signingSecret: signingSecret.trim() || undefined }
        : { matchByEmail: false, delivery })
    }))
    state.value.saved = true
  } catch (e) {
    state.value.error = errorText(e)
  } finally {
    state.value.pending = undefined
  }
}

async function remove() {
  if (state.value.pending) return
  state.value = { pending: 'remove' }
  try {
    await remoteStore.deleteChatApp(props.provider)
    await refresh()
  } catch (e) {
    state.value.error = errorText(e)
  } finally {
    state.value.pending = undefined
  }
}

const slack = computed<boolean>(() => props.provider === 'slack')
const title = computed<string>(() => slack.value ? tt('Slack') : tt('Telegram'))
const status = computed<string>(() => {
  const current = app.value
  if (!current?.configured) {
    return slack.value ? tt('Not connected') : tt('Not connected. Create a bot with @BotFather and paste its token. People link their chat with a code from Settings > Remote, and only private chats are served.')
  }
  const last = current.lastEventAt ? new Date(current.lastEventAt).toLocaleString() : tt('none yet')
  if (slack.value) return tt('Connected to {0} ({1}); last event {2}', [current.teamName || current.teamId, current.teamId, last])
  const activeLabel = current.activeDelivery === 'webhook' ? tt('webhook') : tt('polling')
  return tt('Connected to @{0} by {1}; last update {2}', [current.teamName, activeLabel, last])
})

onMounted(refresh)
</script>

<template>
  <div class="flex flex-col">
    <UiNotice
      v-if="state.error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ state.error }}
    </UiNotice>
    <UiNotice
      v-if="slack && app?.disabledByPolicy"
      appearance="outline"
      class="mb-3"
    >
      {{ tt('Your organization\'s rules turn chat apps off: nothing starts until they allow them again.') }}
    </UiNotice>
    <template v-if="app">
      <UiSettingsRow
        :label="title"
        :description="status"
      >
        <UiButton
          v-if="app.configured"
          size="sm"
          tone="danger"
          :disabled="!!state.pending"
          @click="remove"
        >
          {{ tt('Remove') }}
        </UiButton>
      </UiSettingsRow>
      <UiNotice
        v-if="app.lastError"
        appearance="plain"
        variant="error"
      >
        {{ app.lastError }}
      </UiNotice>
      <template v-if="slack || (app.configured && app.activeDelivery === 'webhook')">
        <UiSettingsRow
          :label="slack ? tt('Request URL') : tt('Webhook')"
          :description="slack
            ? tt('Use it for Event Subscriptions (app_mention, message.im, message.channels) and Interactivity. Scopes: app_mentions:read, chat:write, im:history, channels:history, users:read, users:read.email.')
            : tt('Set on Telegram by this server, with a secret token it checks on every update.')"
        />
        <code class="mb-3 block break-all border border-line px-2 py-1 text-[12px] text-strong">{{ app.requestUrl }}</code>
      </template>
      <SettingsChatBotForm
        v-model="form"
        :aria-label="title"
        :provider="provider"
        :configured="app.configured"
        :pending="state.pending"
        :saved="state.saved"
        @submit="save"
      />
    </template>
  </div>
</template>
