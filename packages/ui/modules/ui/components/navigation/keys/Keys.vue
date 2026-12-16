<script setup lang="ts">
withDefaults(defineProps<{
  keys: string
  size?: 'sm' | 'md'
}>(), { size: 'sm' })
</script>

<template>
  <span class="inline-flex shrink-0 items-center gap-0.5 align-middle">
    <UKbd
      v-for="(k, i) in keys.split(/[+\s]/).filter(Boolean)"
      :key="i"
      :value="k"
      :size="size"
      variant="subtle"
    />
  </span>
</template>
