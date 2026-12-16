<script setup lang="ts">
defineProps<{ inline?: boolean }>()
</script>

<template>
  <span
    role="status"
    :aria-label="tt('Loading')"
    class="pointer-events-none flex items-center justify-center text-muted"
    :class="inline ? 'min-h-12 w-full flex-1' : 'absolute inset-0'"
  >
    <UiIcon
      name="loading"
      :size="inline ? 18 : 24"
      spin
    />
  </span>
</template>
