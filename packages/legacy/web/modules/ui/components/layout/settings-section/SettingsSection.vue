<script setup lang="ts">
defineProps<{
  title: string
  description?: string
}>()
</script>

<template>
  <section
    :aria-label="title"
    class="flex flex-col"
  >
    <h2 class="set-h">
      {{ title }}
    </h2>
    <p
      v-if="description || $slots.description"
      class="set-sub"
    >
      <slot name="description">
        {{ description }}
      </slot>
    </p>
    <slot />
  </section>
</template>
