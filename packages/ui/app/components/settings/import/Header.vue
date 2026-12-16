<script setup lang="ts">
defineProps<{ title: string, running?: boolean }>()
defineEmits<{ back: [] }>()
</script>

<template>
  <div class="mb-1 flex items-center gap-2">
    <UiIconButton
      icon="arrow-left"
      :size="24"
      :icon-size="13"
      :label="tt('Back to import sources')"
      :disabled="running"
      @click="$emit('back')"
    />
    <h2 class="set-h">
      {{ title }}
    </h2>
  </div>
</template>
