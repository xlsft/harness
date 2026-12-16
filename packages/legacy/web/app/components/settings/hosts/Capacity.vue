<script setup lang="ts">
defineProps<{ label: string, value: number, perUser?: boolean, disabled?: boolean }>()
const emit = defineEmits<{ change: [value: string] }>()
</script>

<template>
  <label class="flex items-center gap-1.5 text-muted">
    {{ label }}
    <UiInput
      :model-value="String(value)"
      :disabled="disabled"
      type="number"
      :min="perUser ? 0 : 1"
      size="regular"
      class="w-20 shrink-0 tabular-nums"
      @change="emit('change', ($event.target as HTMLInputElement).value)"
    />
  </label>
</template>
