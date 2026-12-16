<script setup lang="ts">
defineProps<{ variant?: 'fullscreen' | 'inline' }>()
</script>

<template>
  <span
    v-if="variant === 'inline'"
    class="inline-flex shrink-0 items-center justify-center align-middle text-muted"
    role="status"
    :aria-label="tt('Loading')"
  >
    <UiIcon
      name="loading"
      :size="14"
      spin
    />
  </span>
  <div
    v-else
    class="flex h-svh items-center justify-center bg-default"
    role="status"
    :aria-label="tt('Loading harness')"
  >
    <UiMark />
  </div>
</template>
