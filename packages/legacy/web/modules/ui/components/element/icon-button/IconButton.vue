<script setup lang="ts">
import type { IconName } from '../../../utils/icons'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  icon: IconName
  label: string
  size?: 24 | 26 | 28 | 30 | 32
  iconSize?: number
  variant?: 'ghost' | 'outline' | 'primary'
  active?: boolean
  pressed?: boolean
  white?: boolean
  disabled?: boolean
  spin?: boolean
  tooltip?: string
  kbd?: string
}>(), {
  size: 28,
  iconSize: 15,
  variant: 'ghost',
  pressed: undefined
})

const classes = computed<string[]>(() => {
  const size = { 24: 'size-6', 26: 'size-[26px]', 28: 'size-7', 30: 'size-[30px]', 32: 'size-8' }[props.size]
  const border = props.active || props.variant === 'outline' ? 'border-line' : 'border-transparent'
  if (props.disabled) return [size, border, 'cursor-default text-disabled', props.variant === 'primary' ? 'bg-raised' : '']
  if (props.variant === 'primary') return [size, border, 'bg-accent text-on-accent hover:brightness-110 active:brightness-95']
  return [
    size, border,
    props.pressed ? 'bg-raised' : 'hover:bg-hover',
    props.active || props.pressed || props.white ? 'text-strong' : 'text-muted',
    'hover:text-highlighted active:bg-raised'
  ]
})
</script>

<template>
  <UTooltip
    :text="tooltip || label"
    :kbds="kbd ? kbd.split('+') : undefined"
    :delay-duration="500"
    :content="{ side: 'bottom', sideOffset: 4 }"
  >
    <button
      v-bind="$attrs"
      type="button"
      :aria-label="label"
      :aria-pressed="pressed"
      :disabled="disabled"
      class="flex shrink-0 items-center justify-center border focus-visible:outline focus-visible:outline-accent"
      :class="classes"
    >
      <UiIcon
        :name="icon"
        :size="iconSize"
        :spin="spin"
      />
    </button>
  </UTooltip>
</template>
