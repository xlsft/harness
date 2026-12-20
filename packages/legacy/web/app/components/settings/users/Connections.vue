<script setup lang="ts">
import { tt } from '~~/modules/locales/runtime'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useUserConnections } from '~/composables/users/useUserConnections'
import { formatDirectoryAge } from '~/lib/account/time'

const props = defineProps<{ userId: string, disabled: boolean, writable: boolean }>()
const confirming = defineModel<string>('confirming', { required: true })

const connections = useUserConnections(props)
const { sessions, providers, pending, error } = connections
const { confirmAction } = useActionConfirmation(confirming)

const PROTOCOL_LABEL: Record<string, string> = {
  'anthropic': 'Anthropic Messages',
  'openai-chat': 'OpenAI Chat Completions',
  'openai-responses': 'OpenAI Responses',
  'decision-model': tt('Decision model'),
  'http': 'HTTP'
}

const methods = {
  revoke(deviceId?: string) {
    if (!props.writable || pending.value) return
    if (!deviceId && !confirmAction(`revoke:${props.userId}`)) return
    return connections.revoke(deviceId)
  },
  removeProvider(providerId: string) {
    if (!props.writable || pending.value || !confirmAction(`provider:${providerId}`)) return
    return connections.removeProvider(providerId)
  }
}
</script>

<template>
  <UiNotice
    v-if="error"
    variant="error"
    appearance="outline"
  >
    {{ error }}
    <template #actions>
      <UiButton
        size="md"
        :disabled="pending"
        @click="connections.load"
      >
        {{ tt('Try again') }}
      </UiButton>
    </template>
  </UiNotice>
  <div
    class="flex flex-col gap-1.5"
  >
    <div class="flex items-center gap-2 text-[11.5px] text-muted">
      <span>{{ tt('Devices and sessions') }}</span>
      <span class="flex-1" />
      <UiButton
        v-if="writable && sessions && (sessions.devices.length || sessions.webSessions)"
        size="md"
        tone="danger"
        :disabled="pending"
        @click="methods.revoke()"
      >
        {{ confirming === `revoke:${userId}` ? tt('Confirm sign out everywhere') : tt('Sign out everywhere') }}
      </UiButton>
    </div>
    <SettingsLoader
      v-if="!sessions && !error"
      inline
    />
    <template v-else-if="sessions">
      <div
        v-for="d in sessions.devices"
        :key="d.id"
        class="flex items-center gap-2 text-[11.5px]"
      >
        <span class="truncate text-toned">{{ d.name }}</span>
        <span class="truncate text-dimmed">{{ tt('{0} · seen {1}', [[d.os, d.arch].filter(Boolean).join('/'), formatDirectoryAge(d.lastSeenAt)]) }}</span>
        <span class="flex-1" />
        <UiIconButton
          v-if="writable"
          icon="x"
          :size="26"
          :icon-size="12"
          :label="tt('Revoke {0}', [d.name])"
          :disabled="pending"
          @click="methods.revoke(d.id)"
        />
      </div>
      <span class="text-[11.5px] text-dimmed">
        {{ tt('{0}Web sessions: {1}.', [sessions.devices.length ? '' : tt('No connected devices. '), sessions.webSessions]) }}
      </span>
    </template>
  </div>

  <div
    class="flex flex-col gap-1.5"
  >
    <span class="text-[11.5px] text-muted">{{ tt('Personal providers') }}</span>
    <div
      v-for="p in providers"
      :key="p.id"
      class="flex items-center gap-2 text-[11.5px]"
    >
      <span class="truncate text-toned">{{ p.displayName || p.id }}</span>
      <span class="truncate text-dimmed">
        {{ [PROTOCOL_LABEL[p.type] ?? p.type, p.apiKeySet ? tt('key set') : tt('no key'), p.modelCount === 1 ? tt('1 model') : tt('{0} models', [p.modelCount]), p.enabled ? '' : tt('off')].filter(Boolean).join(' · ') }}
      </span>
      <span class="flex-1" />
      <UiButton
        v-if="writable"
        size="md"
        tone="danger"
        :disabled="pending"
        @click="methods.removeProvider(p.id)"
      >
        {{ confirming === `provider:${p.id}` ? tt('Confirm remove') : tt('Remove') }}
      </UiButton>
    </div>
    <span
      v-if="sessions && !providers.length"
      class="text-[11.5px] text-dimmed"
    >{{ tt('None.') }}</span>
  </div>
</template>
