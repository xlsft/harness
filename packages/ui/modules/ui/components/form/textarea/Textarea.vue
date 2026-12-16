<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'code' | 'plain'
  size?: 'sm' | 'regular'
}>(), {
  variant: 'code',
  size: 'regular'
})
const model = defineModel<string>()

const styles = {
  code: {
    base: 'border-accented bg-default py-1.5 font-mono text-xs',
    sm: 'min-h-16',
    regular: 'min-h-18'
  },
  plain: {
    base: 'border-line bg-transparent text-[12.5px]',
    sm: 'py-1',
    regular: 'py-2'
  }
}
</script>

<template>
  <textarea
    v-model="model"
    class="w-full resize-y border px-2 text-strong outline-none focus:border-accent disabled:opacity-60"
    :class="[styles[variant].base, styles[variant][size]]"
  />
</template>
