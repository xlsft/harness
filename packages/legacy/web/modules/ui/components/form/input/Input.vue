<script setup lang="ts">
import { useTemplateRef, type HTMLAttributes } from 'vue'
import type { IconName } from '../../../utils/icons'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  class?: HTMLAttributes['class']
  icon?: IconName
  type?: 'text' | 'number' | 'search' | 'url' | 'email' | 'password' | 'date' | 'time' | 'datetime-local'
  size?: 'sm' | 'regular' | 'md'
  variant?: 'outline' | 'plain' | 'menu'
}>(), {
  type: 'text',
  size: 'sm',
  variant: 'outline'
})
const sizes = {
  sm: 'h-7 text-xs',
  regular: 'h-8 text-[12.5px]',
  md: 'h-9 text-sm'
}
// Vue coerces native number edits. Keep the draft a string so clearing a field differs from zero.
const model = defineModel<string>({ set: value => typeof value === 'number' ? String(value) : value })
const input = useTemplateRef<HTMLInputElement>('input')

function focus(options?: FocusOptions) {
  input.value?.focus(options)
}

defineExpose({ focus })
</script>

<template>
  <span
    :data-ui-outline="variant === 'outline' ? 'input' : undefined"
    class="inline-flex max-w-full items-center gap-2 text-muted has-disabled:opacity-50"
    :class="[
      sizes[size],
      variant === 'menu' && 'w-full border-b border-default px-2.5 focus-within:border-accent',
      variant === 'outline' && 'border border-line focus-within:border-accent',
      variant === 'outline' && (size === 'md' ? 'px-3' : 'px-2'),
      variant === 'plain' && 'focus-within:ring-1 focus-within:ring-accent',
      props.class
    ]"
  >
    <UiIcon
      v-if="icon"
      :name="icon"
      :size="size === 'md' ? 15 : 13"
    />
    <input
      ref="input"
      v-model="model"
      :type="type"
      class="h-full min-w-0 flex-1 bg-transparent text-strong outline-none placeholder:text-muted disabled:cursor-not-allowed"
      v-bind="$attrs"
    >
  </span>
</template>
