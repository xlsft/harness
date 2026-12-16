<script setup lang="ts">
defineProps<{ title: string, handle?: boolean }>()
</script>

<template>
  <section
    :aria-label="title"
    class="flex flex-col border-b border-default px-[13px] py-3 last-of-type:border-b-0"
  >
    <slot name="header">
      <div
        :data-panel-header="handle ? '' : undefined"
        class="flex items-center pb-1"
      >
        <h2 class="min-w-0 flex-1 truncate text-[12px] font-normal text-muted">
          {{ title }}
        </h2>
        <slot name="actions" />
      </div>
    </slot>
    <slot />
  </section>
</template>
