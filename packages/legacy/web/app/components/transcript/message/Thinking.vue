<script setup lang="ts">
import { useStream } from '~/composables/transcript/useStream'
// Thinking (Event.dc.html "thinking"): "Thought for 12s" toggle and the italic thought, expanded by default.
const props = withDefaults(defineProps<{ text: string, durationMs?: number, streaming?: boolean }>(), { durationMs: 0, streaming: false })
useStream(() => props.streaming)
const open = ref<boolean>(true)
const label = computed(() => props.streaming ? 'Thinking' : props.durationMs ? `Thought for ${Math.max(1, Math.round(props.durationMs / 1000))}s` : 'Thought')
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <button
      type="button"
      class="flex items-center gap-2 text-[12.5px] text-muted hover:text-toned"
      :aria-expanded="open"
      @click="open = !open"
    >
      <UiIcon name="thinking" />
      <span :class="{ 'h-shimmer': streaming }">{{ label }}</span>
      <UiIcon
        name="down"
        :size="13"
        :class="open ? '' : '-rotate-90'"
      />
    </button>
    <div
      v-if="open"
      ref="stream"
      class="h-thought border-l-2 border-default py-0.5 pl-3.5 text-[12.5px] leading-[1.6] text-muted italic whitespace-pre-wrap wrap-anywhere select-text"
    >
      {{ text }}
    </div>
  </div>
</template>
