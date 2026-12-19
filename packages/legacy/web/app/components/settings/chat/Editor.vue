<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import { useChatActions, useChatBotForm } from '~/composables/settings/useChatBotForm'
import { CHAT_PROVIDER, type ChatAppInput, type ChatAppView, type ChatKind } from '~/lib/remote/types'

type AppDraft = Required<Omit<ChatAppInput, 'provider'>>

const SLACK_EVENTS = 'app_mention, message.im, message.channels'
const SLACK_SCOPES = 'app_mentions:read, chat:write, im:history, channels:history, users:read, users:read.email'

const props = defineProps<{ provider: ChatKind, adding?: boolean }>()
const emit = defineEmits<{ loaded: [configured: boolean | null], close: [], back: [] }>()
const copyText = useCopyText()
const open = ref(false)
const remoteStore = useRemoteStore()
const app = ref<ChatAppView>()
const form = ref<AppDraft>({ botToken: '', signingSecret: '', enabled: true, matchByEmail: true, delivery: 'auto' })
const { error, run } = useChatActions()

function show(value: ChatAppView) {
  app.value = value
  emit('loaded', value.configured)
  form.value = {
    enabled: value.configured ? value.enabled : true,
    delivery: value.delivery,
    matchByEmail: value.matchByEmail,
    botToken: '',
    signingSecret: ''
  }
}

async function refresh() {
  show(await remoteStore.chatApp(props.provider))
}

const { pending, saved, save, remove } = useChatBotForm(run, async () => {
  const { botToken, signingSecret, enabled, matchByEmail, delivery } = form.value
  show(await remoteStore.putChatApp({
    provider: props.provider,
    enabled,
    botToken: botToken.trim() || undefined,
    ...(props.provider === 'slack'
      ? { matchByEmail, signingSecret: signingSecret.trim() || undefined }
      : { matchByEmail: false, delivery })
  }))
}, async () => {
  await remoteStore.deleteChatApp({ provider: CHAT_PROVIDER[props.provider] })
  await refresh()
  close()
})

const slack = computed<boolean>(() => props.provider === 'slack')
const title = computed<string>(() => slack.value ? tt('Slack') : tt('Telegram'))
const status = computed<string>(() => {
  const current = app.value
  if (!current?.configured) return slack.value
    ? tt('Use the bot token and signing secret from your Slack app.')
    : tt('Create a bot with @BotFather. People can link a private chat with a code from Settings > Remote.')
  const last = current.lastEventAt ? new Date(current.lastEventAt).toLocaleString() : tt('none yet')
  if (slack.value) return tt('Connected to {0} ({1}); last event {2}', [current.teamName || current.teamId, current.teamId, last])
  const activeLabel = current.activeDelivery === 'webhook' ? tt('webhook') : tt('polling')
  return tt('Connected to @{0} by {1}; last update {2}', [current.teamName, activeLabel, last])
})

function close() {
  open.value = false
  error.value = ''
  saved.value = false
  if (app.value) show(app.value)
  emit('close')
}

async function load() {
  if (!await run(refresh)) emit('loaded', null)
}

onMounted(load)
</script>

<template>
  <UiNotice
    v-if="!app && error"
    variant="error"
  >
    {{ title }} · {{ error }}
    <UiButton
      size="md"
      @click="load"
    >
      {{ tt('Retry') }}
    </UiButton>
  </UiNotice>
  <SettingsProviderTile
    v-if="app?.configured"
    :name="title"
    :logo="provider"
    :aria-label="title"
    :dim="!app.enabled"
    @click="open = true"
  >
    {{ app.teamName || app.teamId }} · {{ app.enabled ? tt('Connected') : tt('Disabled') }}
    <span
      v-if="app.lastError"
      class="block break-words text-bad"
    >{{ app.lastError }}</span>
  </SettingsProviderTile>
  <SettingsAddDialog
    v-if="app && (open || adding)"
    :title="title"
    :back="!app.configured"
    :busy="!!pending"
    :error="error"
    @back="close(); emit('back')"
    @close="close"
  >
    <div class="flex min-w-0 flex-col gap-4">
      <p class="set-desc">
        {{ status }}
      </p>
      <UiNotice
        v-if="app.disabledByPolicy"
        appearance="outline"
      >
        {{ tt('Chat apps are disabled by your organization. Sessions cannot start until the policy changes.') }}
      </UiNotice>
      <UiNotice
        v-if="app.lastError"
        variant="error"
      >
        {{ app.lastError }}
      </UiNotice>
      <div
        v-if="slack || (app.configured && app.activeDelivery === 'webhook')"
        class="set-tile flex min-w-0 flex-col gap-2 p-4"
      >
        <h3 class="text-[13px] font-semibold text-strong">
          {{ slack ? tt('Request URL') : tt('Webhook') }}
        </h3>
        <p class="set-desc">
          {{ slack ? tt('Paste this URL into Event Subscriptions and Interactivity in Slack.') : tt('This server registers the webhook with Telegram and verifies incoming updates.') }}
        </p>
        <div class="flex min-w-0 items-center gap-2">
          <UiInput
            readonly
            :model-value="app.requestUrl"
            :aria-label="slack ? tt('Request URL') : tt('Webhook')"
            class="min-w-0 flex-1"
          />
          <UiButton
            size="md"
            @click="copyText(app.requestUrl, tt('Copied'))"
          >
            {{ tt('Copy') }}
          </UiButton>
        </div>
        <details
          v-if="slack"
          class="group text-xs text-muted"
        >
          <summary class="cursor-pointer list-none text-accent flex items-center gap-1">
            <UiIcon
              class="group-open:rotate-90"
              name="right"
              :size="12"
            />{{ tt('Required events and scopes') }}
          </summary>
          <p class="mt-2">
            {{ tt('Events') }} · {{ SLACK_EVENTS }}
          </p>
          <p class="mt-1">
            {{ tt('Scopes') }} · {{ SLACK_SCOPES }}
          </p>
        </details>
      </div>
      <SettingsChatBotForm
        v-model="form"
        :aria-label="title"
        :provider="provider"
        :configured="app.configured"
        :pending="pending"
        :saved="saved"
        @submit="save"
      >
        <SettingsProviderRemove
          v-if="app.configured"
          :disabled="!!pending"
          :target="app.teamName || app.teamId || title"
          :action="tt('Remove')"
          :warning="tt('This disconnects the chat app for everyone on this server.')"
          :remove="remove"
        />
      </SettingsChatBotForm>
    </div>
  </SettingsAddDialog>
</template>
