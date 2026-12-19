<script setup lang="ts">
import type { DeviceDecision } from '~/composables/transcript/useDeviceRequest'
import type { IconName } from '~~/modules/ui/utils/icons'

defineProps<{
  decision: DeviceDecision
  icon: IconName
  title: string
  summary: string
  summaryClass: string
  confirmLabel: string
  declineLabel: string
}>()
</script>

<template>
  <UiCard
    v-if="decision.pending"
    tone="accent"
    :icon="icon"
    :title="title"
    :status="tt('waiting')"
  >
    <template #header>
      <slot name="header" />
    </template>
    <slot :disabled="decision.remote !== false || decision.sending" />
    <UiNotice
      v-if="decision.error"
      variant="error"
      appearance="plain"
    >
      {{ decision.error }}
    </UiNotice>
    <span
      v-if="decision.remote === undefined"
      class="text-xs text-muted"
    >{{ tt('Waiting for session details…') }}</span>
    <span
      v-else-if="decision.remote"
      class="text-xs text-muted"
    >{{ tt('Only someone at the machine running this session can answer.') }}</span>
    <div
      v-else
      class="flex flex-wrap gap-2"
    >
      <UiButton
        variant="primary"
        size="lg"
        :disabled="decision.sending || decision.disabled"
        @click="decision.respond(true)"
      >
        {{ confirmLabel }}
      </UiButton>
      <UiButton
        size="lg"
        :disabled="decision.sending"
        @click="decision.respond(false)"
      >
        {{ declineLabel }}
      </UiButton>
    </div>
  </UiCard>
  <div
    v-else
    class="flex items-center gap-2 text-xs text-muted"
  >
    <UiIcon
      :name="icon"
      :size="14"
      :class="summaryClass"
    />
    <span class="truncate">{{ summary }}</span>
  </div>
</template>
