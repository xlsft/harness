<script setup lang="ts">
defineProps<{ title: string, description: string }>()
</script>

<template>
  <section
    :aria-label="title"
    class="mb-8 flex flex-col"
  >
    <h3 class="m-0 text-[13px] font-semibold text-strong">
      {{ title }}
    </h3>
    <p class="m-0 mt-1 mb-3 text-[12px] text-muted">
      {{ description }}
    </p>
    <div class="overflow-hidden border border-default">
      <slot />
    </div>
    <slot name="footer" />
  </section>
</template>
