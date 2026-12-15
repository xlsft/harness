<script setup lang="ts">
const props = withDefaults(defineProps<{
  variant?: 'error' | 'warning' | 'info'
  appearance?: 'accent' | 'outline' | 'plain'
}>(), {
  variant: 'info',
  appearance: 'accent'
})

const NOTICE_STYLES = {
  error: { accent: 'border-l-bad', outline: 'border-bad text-bad', plain: 'text-bad' },
  warning: { accent: 'border-l-warn', outline: 'border-warn text-warn', plain: 'text-warn' },
  info: { accent: 'border-l-accent', outline: 'border-accent text-toned', plain: 'text-toned' }
}
</script>

<template>
  <div
    :role="variant === 'error' ? 'alert' : 'status'"
    class="m-0 min-w-0 text-xs wrap-anywhere"
    :class="[
      NOTICE_STYLES[props.variant][props.appearance],
      appearance === 'accent' && 'border border-l-2 border-default px-2.5 py-1.5 text-toned',
      appearance === 'outline' && 'border px-3 py-2'
    ]"
  >
    <slot />
  </div>
</template>
