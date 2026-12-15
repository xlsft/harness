<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { IconName } from '~~/modules/ui/utils/icons'

const props = defineProps<{
  sessionId: string
  pending: boolean
  icon: IconName
  title: string
  summary: string
  summaryClass: string
  confirmLabel: string
  declineLabel: string
  disabled: boolean
  answer: (confirm: boolean) => Promise<void>
}>()
const store = useSessionStore()
const remote = computed<boolean>(() => !!store.sessions[props.sessionId]?.meta.remote)
const { submit, run, pending: sending, error } = useFormSubmission(() => props.answer(true))

function respond(confirm: boolean) {
  if (!props.pending || remote.value || (confirm && props.disabled)) return
  return confirm ? submit() : run(() => props.answer(false))
}
</script>

<template>
  <UiCard
    v-if="pending"
    tone="accent"
    :icon="icon"
    :title="title"
    :status="tt('waiting')"
  >
    <template #header>
      <slot name="header" />
    </template>
    <slot :disabled="remote || sending" />
    <UiNotice
      v-if="error"
      variant="error"
      appearance="plain"
    >
      {{ error }}
    </UiNotice>
    <span
      v-if="remote"
      class="text-xs text-muted"
    >{{ tt('Only someone at the machine running this session can answer.') }}</span>
    <div
      v-else
      class="flex flex-wrap gap-2"
    >
      <UiButton
        variant="primary"
        size="lg"
        :disabled="sending || disabled"
        @click="respond(true)"
      >
        {{ confirmLabel }}
      </UiButton>
      <UiButton
        size="lg"
        :disabled="sending"
        @click="respond(false)"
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
