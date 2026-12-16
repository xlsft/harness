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
  return tt('When paused, the bot replies with a notice and stays connected.')
})
const tokenLabel = computed<string>(() => {
  if (props.personal) return tt('Your bot\'s token')
  return slack.value ? tt('Bot token') : tt('Telegram bot token')
})
const placeholder = computed<string>(() => {
  if (props.configured) return tt('Leave blank to keep the saved token')
  return slack.value ? tt('xoxb-…') : tt('123456:ABC-…')
})
const deliveryOptions = computed(() => [
  { value: 'auto', label: tt('Automatic'), hint: tt('A webhook when this server has a public HTTPS address, polling otherwise') },
  { value: 'webhook', label: tt('Webhook'), hint: tt('Telegram calls this server') },
  { value: 'polling', label: tt('Polling'), hint: tt('This server asks Telegram; no public address needed') }
])
</script>

<template>
  <form
    class="flex flex-col gap-3"
    @submit.prevent="!pending && emit('submit')"
  >
    <p
      v-if="personal"
      class="m-0 text-[11.5px] text-muted"
    >
      {{ tt('Only you can see or change it; the token is stored encrypted and never shown again.') }}
    </p>
    <UiField
      v-model="form.botToken"
      size="regular"
      type="password"
      autocomplete="off"
      :disabled="!!pending"
      :label="tokenLabel"
      :placeholder="placeholder"
    />
    <UiField
      v-if="slack"
      v-model="form.signingSecret"
      size="regular"
      type="password"
      autocomplete="off"
      :disabled="!!pending"
      :label="tt('Signing secret')"
      :placeholder="configured ? tt('Leave blank to keep the saved secret') : tt('From Slack app credentials')"
    />
    <UiSettingsSelect
      v-else
      v-model="form.delivery"
      :options="deliveryOptions.map(({ value, label }) => ({ value, label }))"
      :description="deliveryOptions.find(option => option.value === form.delivery)?.hint"
      :disabled="!!pending"
      :label="tt('Updates')"
      wide
    />
    <UiSettingsToggle
      v-model="form.enabled"
      :disabled="!!pending"
      :label="tt('Accept messages')"
      :description="onDescription"
    />
    <UiSettingsToggle
      v-if="slack"
      :model-value="!!form.matchByEmail"
      :disabled="!!pending"
      :label="tt('Link by email')"
      :description="tt('Match Slack emails to directory accounts or verified addresses. Others can use a code from Settings > Remote.')"
      @update:model-value="form.matchByEmail = $event"
    />
    <div class="flex items-center justify-end gap-3">
      <slot />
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
        {{ pending === 'save' ? tt('Checking the token…') : configured || personal ? tt('Save') : tt('Connect') }}
      </UiButton>
    </div>
  </form>
</template>
