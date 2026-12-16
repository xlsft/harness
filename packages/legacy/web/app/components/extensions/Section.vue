<script setup lang="ts">
defineProps<{ title: string, compact?: boolean }>()
</script>

<template>
  <section
    :aria-label="title"
    class="flex flex-col"
    :class="compact ? 'gap-1' : 'gap-1.5'"
  >
    <h3 class="m-0 text-xs font-normal text-muted">
      {{ title }}
    </h3>
    <slot />
  </section>
</template>
