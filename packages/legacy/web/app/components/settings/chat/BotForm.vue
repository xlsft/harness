<script setup lang="ts">
import type { ChatBotInput, ChatKind } from '~/lib/remote/types'

interface BotDraft extends Required<ChatBotInput> {
  signingSecret?: string
  matchByEmail?: boolean
}

const props = defineProps<{
  provider: ChatKind
  configured: boolean
  personal?: boolean
  pending?: 'save' | 'remove'
  saved?: boolean
}>()
const emit = defineEmits<{ submit: [], cancel: [] }>()
const form = defineModel<BotDraft>({ required: true })

const slack = computed<boolean>(() => props.provider === 'slack')
const onDescription = computed<string | undefined>(() => {
  if (props.personal) return
  return slack.value ? tt('Off keeps the app connected and answers people with a short notice.') : tt('Off keeps the bot connected and answers people with a short notice.')
})
const tokenLabel = computed<string>(() => {
  if (props.personal) return tt('Your bot\'s token')
  return slack.value ? tt('Bot token') : tt('Telegram bot token')
})
const placeholder = computed<string>(() => {
  if (props.configured) return tt('Bot token (stored; leave empty to keep)')
  return slack.value ? tt('Bot token (xoxb-...)') : tt('Bot token (123456:ABC-...)')
})
const deliveryOptions = computed(() => [
  { value: 'auto', label: tt('Automatic'), hint: tt('A webhook when this server has a public HTTPS address, polling otherwise') },
  { value: 'webhook', label: tt('Webhook'), hint: tt('Telegram calls this server') },
  { value: 'polling', label: tt('Polling'), hint: tt('This server asks Telegram; no public address needed') }
])
</script>

<template>
  <form
    class="flex flex-col gap-2"
    @submit.prevent="!pending && emit('submit')"
  >
    <p
      v-if="personal"
      class="m-0 text-[11.5px] text-muted"
    >
      {{ tt('Only you can see or change it; the token is stored encrypted and never shown again.') }}
    </p>
    <UiInput
      v-model="form.botToken"
      type="password"
      autocomplete="off"
      :disabled="!!pending"
      :aria-label="tokenLabel"
      :placeholder="placeholder"
    />
    <UiInput
      v-if="slack"
      v-model="form.signingSecret"
      type="password"
      autocomplete="off"
      :disabled="!!pending"
      :aria-label="tt('Signing secret')"
      :placeholder="configured ? tt('Signing secret (stored; leave empty to keep)') : tt('Signing secret')"
    />
    <UiSettingsSelect
      v-else
      v-model="form.delivery"
      :options="deliveryOptions"
      :disabled="!!pending"
      :label="tt('Updates')"
      wide
    />
    <UiSettingsToggle
      v-model="form.enabled"
      :disabled="!!pending"
      :label="tt('On')"
      :description="onDescription"
    />
    <UiSettingsToggle
      v-if="slack"
      :model-value="!!form.matchByEmail"
      :disabled="!!pending"
      :label="tt('Link by email')"
      :description="tt('A Slack user whose profile email matches an account from the directory, or with a verified email, is linked to it. Otherwise people link with a code from Settings > Remote.')"
      @update:model-value="form.matchByEmail = $event"
    />
    <div class="flex items-center justify-end gap-3">
      <span
        v-if="saved"
        role="status"
        class="text-[12px] text-ok"
      >{{ tt('Saved') }}</span>
      <UiButton
        v-if="personal"
        size="md"
        @click="emit('cancel')"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="!!pending"
      >
        {{ pending === 'save' ? tt('Checking the token…') : tt('Save') }}
      </UiButton>
    </div>
  </form>
</template>
