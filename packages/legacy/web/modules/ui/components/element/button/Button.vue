<script setup lang="ts">
const props = withDefaults(defineProps<{
  variant?: 'outline' | 'primary' | 'ghost'
  size?: 'xs' | 'sm' | 'md' | 'lg'
  tone?: 'default' | 'danger' | 'muted'
  type?: 'button' | 'submit'
}>(), {
  variant: 'outline',
  size: 'xs',
  tone: 'default',
  type: 'button'
})

const cls = computed<(string | false)[]>(() => [
  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap leading-[1.6] select-none disabled:opacity-50',
  {
    xs: 'px-2 py-px text-[11px]',
    sm: 'px-2.5 py-[3px] text-[11.5px]',
    md: 'px-3 py-[5px] text-[12px]',
    lg: 'px-3 py-1.5 text-[12px]'
  }[props.size],
  props.variant === 'primary'
    ? 'bg-accent text-on-accent hover:brightness-110'
    : props.variant === 'outline'
      ? 'border border-line hover:bg-hover'
      : 'hover:text-highlighted',
  props.variant !== 'primary' && (props.tone === 'danger' ? 'text-bad' : props.tone === 'muted' ? 'text-muted' : 'text-strong')
])
</script>

<template>
  <button
    :type="type"
    :data-ui-outline="variant === 'outline' ? 'button' : undefined"
    :class="cls"
  >
    <slot />
  </button>
</template>
