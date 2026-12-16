<script setup lang="ts">
const query = defineModel<string>()
defineEmits<{ refresh: [] }>()
defineProps<{ refreshing?: boolean, refreshable?: boolean }>()
</script>

<template>
  <div class="flex items-center gap-2 px-5 py-3">
    <UiInput
      v-model="query"
      type="search"
      icon="search"
      size="regular"
      :placeholder="tt('Find a provider')"
      :aria-label="tt('Find a provider')"
      class="min-w-0 flex-1"
      autofocus
    />
    <UiIconButton
      v-if="refreshable"
      icon="refresh"
      :label="tt('Refresh')"
      :disabled="refreshing"
      @click="$emit('refresh')"
    />
  </div>
</template>
