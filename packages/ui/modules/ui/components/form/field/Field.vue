<script setup lang="ts">
import UiInput from '../input/Input.vue'
import UiTextarea from '../textarea/Textarea.vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string, compact?: boolean, multiline?: boolean }>()
const value = defineModel<string>()
</script>

<template>
  <label :class="compact ? 'min-w-0 flex-1' : 'flex flex-col gap-1 text-[11.5px] text-muted'">
    <span v-if="!compact">{{ label }}</span>
    <UiTextarea
      v-if="multiline"
      v-model="value"
      :aria-label="label"
      spellcheck="false"
      size="sm"
      v-bind="$attrs"
    />
    <UiInput
      v-else
      v-model="value"
      :aria-label="label"
      size="regular"
      class="w-full bg-default"
      v-bind="$attrs"
    />
  </label>
</template>
