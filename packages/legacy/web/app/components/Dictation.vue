<script setup lang="ts">
defineProps<{ elapsed: string, waveform: number[], variant?: 'comment' | 'message' }>()
const emit = defineEmits<{ cancel: [], insert: [] }>()
</script>

<template>
  <div
    class="flex min-h-11 items-center gap-2.5 border border-bad bg-surface px-2"
  >
    <span class="size-2 bg-bad" /><span class="text-xs text-strong">{{ elapsed }}</span>
    <div class="flex h-6 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden">
      <span
        v-for="(h, i) in waveform"
        :key="i"
        class="w-0.5 shrink-0 bg-bad"
        :style="{ height: `${h}px` }"
      />
    </div>
    <div class="flex items-center gap-1">
      <UiIconButton
        v-if="variant !== 'comment'"
        icon="close"
        :label="tt('Cancel recording')"
        @click="emit('cancel')"
      />
      <UiIconButton
        icon="check"
        :label="tt('Insert the text')"
        :tooltip="tt('Insert the text without sending')"
        @click="emit('insert')"
      />
      <slot />
    </div>
  </div>
</template>
