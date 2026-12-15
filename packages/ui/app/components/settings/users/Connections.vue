<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { UserProviderView, UserSessions } from '~/lib/users/types'
import { formatAge } from '~/utils/format'

const props = defineProps<{ userId: string, disabled: boolean, writable: boolean }>()
const confirming = defineModel<string>('confirming', { required: true })

const users = useUsersStore()
const { error, run } = useSettingsAction()
const { confirmAction } = useActionConfirmation(confirming)

const PROTOCOL_LABEL: Record<string, string> = {
  'anthropic': 'Anthropic Messages',
  'openai-chat': 'OpenAI Chat Completions',
  'openai-responses': 'OpenAI Responses',
  'decision-model': 'Decision model',
  'http': 'HTTP'
}

const sessions = ref<UserSessions>()
const providers = ref<UserProviderView[]>([])
const pending = ref<boolean>(false)
let revision = 0

async function update(action: (id: string, current: () => boolean) => Promise<void>) {
  const request = ++revision
  const current = () => request === revision
  pending.value = true
  error.value = ''
  await run(() => action(props.userId, current))
  if (current()) pending.value = false
}

const methods = {
  load() {
    return update(async (id, current) => {
      const [active, personal] = await Promise.all([users.sessions(id), users.providers(id)])
      if (!current()) return
      sessions.value = active
      providers.value = personal
    })
  },
  revoke(deviceId?: string) {
    if (!props.writable || pending.value) return
    if (!deviceId && !confirmAction(`revoke:${props.userId}`)) return
    return update(async (id, current) => {
      await users.revokeSessions(id, deviceId)
      if (!current()) return
      const active = await users.sessions(id)
      if (current()) sessions.value = active
    })
  },
  removeProvider(providerId: string) {
    if (!props.writable || pending.value || !confirmAction(`provider:${providerId}`)) return
    return update(async (id, current) => {
      await users.removeProvider(id, providerId)
      if (!current()) return
      const personal = await users.providers(id)
      if (current()) providers.value = personal
    })
  }
}

// Disabling an account also changes its active sessions.
watch([() => props.userId, () => props.disabled], () => {
  sessions.value = undefined
  providers.value = []
  void methods.load()
}, { immediate: true, flush: 'sync' })
onScopeDispose(() => {
  revision++
})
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
        :disabled="pending"
        @click="methods.load"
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
        size="xs"
        tone="danger"
        :disabled="pending"
        @click="methods.revoke()"
      >
        {{ confirming === `revoke:${userId}` ? tt('Confirm sign out everywhere') : tt('Sign out everywhere') }}
      </UiButton>
    </div>
    <span
      v-if="!sessions && !error"
      class="text-[11.5px] text-dimmed"
    >{{ tt('Loading…') }}</span>
    <template v-else-if="sessions">
      <div
        v-for="d in sessions.devices"
        :key="d.id"
        class="flex items-center gap-2 text-[11.5px]"
      >
        <span class="truncate text-toned">{{ d.name }}</span>
        <span class="truncate text-dimmed">{{ tt('{0} · seen {1}', [[d.os, d.arch].filter(Boolean).join('/'), d.lastSeenAt ? formatAge(Date.now() - new Date(d.lastSeenAt).getTime()) : 'never']) }}</span>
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
        {{ tt('{0}{1} web {2}.', [sessions.devices.length ? '' : tt('No connected devices. '), sessions.webSessions, sessions.webSessions === 1 ? 'session' : 'sessions']) }}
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
      <span class="truncate text-toned">{{ p.name }}</span>
      <span class="truncate text-dimmed">
        {{ [PROTOCOL_LABEL[p.type] ?? p.type, p.keySet ? 'key set' : 'no key', `${p.modelCount} ${p.modelCount === 1 ? 'model' : 'models'}`, p.enabled ? '' : 'off'].filter(Boolean).join(' · ') }}
      </span>
      <span class="flex-1" />
      <UiButton
        v-if="writable"
        size="xs"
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
