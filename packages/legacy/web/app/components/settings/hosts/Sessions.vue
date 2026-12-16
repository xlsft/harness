<script setup lang="ts">
import { cloudStateText, formatBytes, type CloudSessionView } from '~/lib/hosts/types'

defineProps<{
  sessions: CloudSessionView[]
  stopping: ReadonlySet<string>
  canRemove: boolean
  personal?: boolean
}>()
const emit = defineEmits<{ stop: [id: string, end: boolean] }>()
const LIVE_STATES: CloudSessionView['state'][] = ['starting', 'running', 'idle']
</script>

<template>
  <div class="flex flex-col">
    <div
      v-for="session in sessions"
      :key="session.id"
      class="flex flex-wrap items-center gap-2 border-b border-line py-1"
    >
      <span class="min-w-0 flex-1 truncate text-toned">{{ session.repositoryKey }}</span>
      <span class="text-muted">{{ personal ? session.hostName : session.userName }}</span>
      <span class="text-muted">{{ cloudStateText(session.state) }}</span>
      <template v-if="!personal">
        <span
          v-if="session.diskBytes"
          class="text-muted"
        >{{ formatBytes(session.diskBytes) }}</span>
        <span
          v-if="session.error"
          class="truncate text-warn"
          :title="session.error"
        >{{ session.error }}</span>
      </template>
      <UiButton
        v-if="canRemove && LIVE_STATES.includes(session.state)"
        size="md"
        :disabled="stopping.has(session.id)"
        @click="emit('stop', session.id, false)"
      >
        {{ tt('Remove container') }}
      </UiButton>
      <UiButton
        v-if="personal && session.state !== 'ended'"
        size="md"
        :disabled="stopping.has(session.id)"
        @click="emit('stop', session.id, true)"
      >
        {{ tt('End') }}
      </UiButton>
    </div>
  </div>
</template>
