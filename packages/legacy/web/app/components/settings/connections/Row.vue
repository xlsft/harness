<script setup lang="ts">
import { TrackerAuthMethod, type KnowledgeConnection, type TrackerConnection } from '~/lib/issues/types'

defineProps<{
  connection: TrackerConnection | KnowledgeConnection
  monogram: string
  description: string
  status: string
  editable: boolean
  remove: () => Promise<boolean>
  pending?: boolean
}>()
const emit = defineEmits<{ authorize: [], test: [], edit: [], toggle: [] }>()
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-3 px-4 py-3"
  >
    <div class="flex min-w-0 grow basis-44 items-center gap-3">
      <UiMonogram
        icon="box"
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
        size="md"
        @click="emit('authorize')"
      >
        {{ connection.hasSecret ? tt('Authorize again') : tt('Authorize') }}
      </UiButton>
      <UiButton
        size="md"
        @click="emit('test')"
      >
        {{ tt('Test') }}
      </UiButton>
      <UiButton
        size="md"
        @click="emit('edit')"
      >
        {{ tt('Change') }}
      </UiButton>
      <UiButton
        size="md"
        :disabled="pending"
        @click="emit('toggle')"
      >
        {{ connection.enabled ? tt('Disable') : tt('Enable') }}
      </UiButton>
      <SettingsProviderRemove
        :label="tt('Remove {0}', [connection.name])"
        :target="connection.name"
        :disabled="pending"
        :action="tt('Remove')"
        :warning="tt('This removes the connection and its saved credentials.')"
        :remove="remove"
      />
    </div>
  </div>
</template>
