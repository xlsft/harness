<script setup lang="ts">
import { TrackerAuthMethod, type KnowledgeConnection, type TrackerConnection } from '~/lib/issues/types'

defineProps<{
  connection: TrackerConnection | KnowledgeConnection
  monogram: string
  description: string
  status: string
  editable: boolean
  confirming: boolean
}>()
const emit = defineEmits<{ authorize: [], test: [], edit: [], toggle: [], remove: [] }>()
</script>

<template>
  <div
    class="flex items-center gap-3 border-t border-default py-2.5 pr-3 pl-[52px]"
  >
    <SettingsMonogram
      :text="monogram"
      :dim="!connection.enabled"
    />
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="flex items-center gap-2 text-[12.5px] text-strong">
        {{ connection.name }}
        <span
          v-if="!connection.enabled"
          class="text-[11px] text-dimmed"
        >{{ tt('disabled') }}</span>
      </span>
      <span class="truncate text-[11.5px] text-muted">{{ description }}</span>
      <span
        class="truncate text-[11.5px]"
        :class="connection.lastError ? 'text-bad' : 'text-muted'"
      >{{ status }}</span>
    </span>
    <template v-if="editable">
      <UiButton
        v-if="connection.auth === TrackerAuthMethod.OAUTH && !('borrow' in connection && connection.borrow?.id)"
        size="sm"
        @click="emit('authorize')"
      >
        {{ connection.hasSecret ? tt('Authorize again') : tt('Authorize') }}
      </UiButton>
      <UiButton
        size="sm"
        @click="emit('test')"
      >
        {{ tt('Test') }}
      </UiButton>
      <UiButton
        size="sm"
        @click="emit('edit')"
      >
        {{ tt('Change') }}
      </UiButton>
      <UiButton
        size="sm"
        @click="emit('toggle')"
      >
        {{ connection.enabled ? tt('Disable') : tt('Enable') }}
      </UiButton>
      <UiButton
        size="sm"
        tone="danger"
        :aria-label="tt('Remove {0}', [connection.name])"
        @click="emit('remove')"
      >
        {{ confirming ? tt('Remove for good') : tt('Remove') }}
      </UiButton>
    </template>
  </div>
</template>
