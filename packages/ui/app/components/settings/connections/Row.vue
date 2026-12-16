<script setup lang="ts">
import { TrackerAuthMethod, type KnowledgeConnection, type TrackerConnection } from '~/lib/issues/types'

defineProps<{
  connection: TrackerConnection | KnowledgeConnection
  monogram: string
  description: string
  status: string
  editable: boolean
  confirming: boolean
  pending?: boolean
}>()
const emit = defineEmits<{ authorize: [], test: [], edit: [], toggle: [], remove: [] }>()
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-3 border-t border-default px-3 py-2.5 sm:pl-[52px]"
  >
    <div class="flex min-w-0 grow basis-44 items-center gap-3">
      <UiMonogram
        :text="monogram"
        :dim="!connection.enabled"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="flex flex-wrap items-center gap-2 text-[12.5px] text-strong">
          <span class="truncate">{{ connection.name }}</span>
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
    </div>
    <div
      v-if="editable"
      class="flex min-w-0 flex-wrap items-center gap-2"
    >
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
        :disabled="pending"
        @click="emit('toggle')"
      >
        {{ connection.enabled ? tt('Disable') : tt('Enable') }}
      </UiButton>
      <UiButton
        size="sm"
        tone="danger"
        :aria-label="tt('Remove {0}', [connection.name])"
        :disabled="pending"
        @click="emit('remove')"
      >
        {{ confirming ? tt('Remove for good') : tt('Remove') }}
      </UiButton>
    </div>
  </div>
</template>
