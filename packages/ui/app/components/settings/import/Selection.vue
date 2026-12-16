<script setup lang="ts">
defineProps<{ title: string, all: boolean, disabled: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <div class="flex items-center gap-2">
    <h3 class="m-0 flex-1 text-[13px] font-semibold text-strong">
      {{ title }}
    </h3>
    <UiButton
      size="xs"
      :disabled="disabled"
      @click="$emit('toggle')"
    >
      {{ all ? tt('Clear') : tt('Select all') }}
    </UiButton>
  </div>
</template>
