<script setup lang="ts">
import type { IconName } from '../../utils/icons'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  icon: IconName
  label: string
  size?: 26 | 28 | 30 | 32
  iconSize?: number
  active?: boolean
  pressed?: boolean
  tooltip?: string
  kbd?: string
}>(), {
  size: 28,
  iconSize: 15,
  pressed: undefined
})

const classes = computed<string[]>(() => [
  { 26: 'size-[26px]', 28: 'size-7', 30: 'size-[30px]', 32: 'size-8' }[props.size],
  props.active ? 'border-line text-strong' : props.pressed ? 'border-transparent bg-raised text-strong' : 'border-transparent text-muted'
])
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
      class="flex shrink-0 items-center justify-center border hover:text-highlighted"
      :class="classes"
    >
      <UiIcon
        :name="icon"
        :size="iconSize"
      />
    </button>
  </UTooltip>
</template>
