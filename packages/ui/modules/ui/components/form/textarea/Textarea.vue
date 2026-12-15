<script setup lang="ts">
withDefaults(defineProps<{
  size?: 'sm' | 'regular'
}>(), {
  size: 'regular'
})
const model = defineModel<string>()
</script>

<template>
  <textarea
    v-model="model"
    class="w-full resize-y border border-accented bg-default px-2 py-1.5 font-mono text-xs text-strong outline-none focus:border-accent disabled:opacity-60"
    :class="size === 'sm' ? 'min-h-16' : 'min-h-18'"
  />
</template>
