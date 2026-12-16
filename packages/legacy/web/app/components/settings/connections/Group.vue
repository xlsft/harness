<script setup lang="ts">
defineProps<{ title: string, description: string }>()
</script>

<template>
  <section
    :aria-label="title"
    class="mt-2 mb-5 flex flex-col"
  >
    <div class="flex items-center justify-between gap-3">
      <h3 class="m-0 text-[13px] font-semibold text-strong">
        {{ title }}
      </h3>
      <slot name="actions" />
    </div>
    <p class="m-0 mt-1 mb-3 text-[12px] text-muted">
      {{ description }}
    </p>
    <div class="set-list [&>*]:set-tile [&>*]:overflow-hidden">
      <slot />
    </div>
    <slot name="footer" />
  </section>
</template>
