<script setup lang="ts">
const props = withDefaults(defineProps<{
  dismissLabel?: string
  variant?: 'error' | 'warning' | 'info'
  appearance?: 'accent' | 'outline' | 'plain'
}>(), {
  variant: 'info',
  appearance: 'accent'
})

const emit = defineEmits<{ dismiss: [] }>()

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
      dismissLabel && 'flex items-start gap-2',
      NOTICE_STYLES[props.variant][props.appearance],
      appearance === 'accent' && 'border border-l-2 border-default px-2.5 py-1.5 text-toned',
      appearance === 'outline' && 'border px-3 py-2'
    ]"
  >
    <template v-if="dismissLabel">
      <span class="min-w-0 flex-1"><slot /></span>
      <UiIconButton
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
