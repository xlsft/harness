<script setup lang="ts">
const props = withDefaults(defineProps<{
  dismissLabel?: string
  variant?: 'error' | 'warning' | 'info'
  appearance?: 'accent' | 'outline' | 'plain' | 'bar'
}>(), {
  variant: 'info',
  appearance: 'accent'
})

const emit = defineEmits<{ dismiss: [] }>()

const NOTICE_STYLES = {
  error: { accent: 'border-l-bad', outline: 'border-bad text-bad', plain: 'text-bad', bar: 'text-bad' },
  warning: { accent: 'border-l-warn', outline: 'border-warn text-warn', plain: 'text-warn', bar: 'text-warn' },
  info: { accent: 'border-l-accent', outline: 'border-accent text-toned', plain: 'text-toned', bar: 'text-toned' }
}
</script>

<template>
  <div
    :role="variant === 'error' ? 'alert' : 'status'"
    class="m-0 min-w-0 text-xs wrap-anywhere"
    :class="[
      $slots.actions && 'flex items-center gap-2',
      dismissLabel && !$slots.actions && 'flex items-start gap-2',
      NOTICE_STYLES[props.variant][props.appearance],
      appearance === 'bar' && 'max-h-1/2 shrink-0 overflow-auto border-b border-line px-3 py-1.5',
      appearance === 'accent' && 'border border-l-2 border-default px-2.5 py-1.5 text-toned',
      appearance === 'outline' && 'border px-3 py-2'
    ]"
  >
    <template v-if="dismissLabel || $slots.actions">
      <div class="min-w-0 flex-1">
        <slot />
      </div>
      <slot name="actions" />
      <UiIconButton
        v-if="dismissLabel"
        icon="x"
        :label="dismissLabel"
        :size="26"
        :icon-size="12"
        @click="emit('dismiss')"
      />
    </template>
    <slot v-else />
  </div>
</template>
