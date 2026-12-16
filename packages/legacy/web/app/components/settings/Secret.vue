<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'

defineProps<{ value: string, title: string, description?: string, copiedLabel?: string, stacked?: boolean }>()
const emit = defineEmits<{ done: [] }>()
const copyText = useCopyText()
</script>

<template>
  <div class="flex min-w-0 flex-col gap-2 border border-accent px-3 py-2.5 text-xs">
    <span class="text-strong">{{ title }}</span>
    <span
      v-if="description"
      class="text-muted"
    >{{ description }}</span>
    <div class="flex flex-wrap items-center gap-2">
      <code
        class="min-w-0 flex-1 border border-default bg-default px-2 py-1 font-mono text-strong select-all"
        :class="stacked ? 'basis-full break-all' : 'truncate'"
      >{{ value }}</code>
      <UiButton
        size="md"
        @click="copyText(value, copiedLabel)"
      >
        {{ tt('Copy') }}
      </UiButton>
      <UiButton
        size="md"
        variant="ghost"
        tone="muted"
        @click="emit('done')"
      >
        {{ tt('Done') }}
      </UiButton>
    </div>
  </div>
</template>
