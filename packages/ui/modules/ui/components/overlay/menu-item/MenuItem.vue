<script setup lang="ts">
import type { IconName } from '~~/modules/ui/utils/icons'

withDefaults(defineProps<{
  role?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio'
  checked?: boolean
  value?: string
  // Shortcut shown as UKbd keys ("meta+k"), in place of a value.
  kbd?: string
  valueClass?: string
  sub?: boolean
  subSize?: number
  icon?: IconName
  highlight?: boolean
  active?: boolean
  danger?: boolean
  disabled?: boolean
  gap?: string
  // Keep the 14px check slot when unchecked, so values line up.
  reserve?: boolean
}>(), {
  role: 'menuitem',
  checked: false,
  value: '',
  kbd: '',
  valueClass: 'text-muted',
  sub: false,
  subSize: 12,
  icon: undefined,
  highlight: false,
  active: false,
  danger: false,
  disabled: false,
  gap: 'gap-2',
  reserve: false
})
</script>

<template>
  <div
    :role="role"
    :aria-checked="role === 'menuitem' ? undefined : checked"
    :aria-disabled="disabled || undefined"
    class="flex cursor-pointer items-center border-l-2 px-[9px] py-1.5"
    :class="[
      gap,
      highlight ? 'border-accent bg-raised text-strong' : 'border-transparent',
      !highlight && (disabled ? 'text-muted' : danger ? 'text-bad hover:bg-raised' : [active ? 'text-strong' : 'text-toned', 'hover:border-accent hover:bg-raised hover:text-strong'])
    ]"
  >
    <UiIcon
      v-if="icon"
      :name="icon"
      :size="14"
    />
    <slot />
    <span class="flex-1" />
    <UiKeys
      v-if="kbd"
      :keys="kbd"
    />
    <span
      v-else-if="value"
      :class="valueClass"
    >{{ value }}</span>
    <UiIcon
      v-if="sub"
      name="right"
      :size="subSize"
      class="text-muted"
    />
    <UiIcon
      v-else-if="checked"
      name="check"
      :size="14"
      class="text-accent"
    />
    <span
      v-else-if="reserve"
      class="size-3.5 shrink-0"
    />
  </div>
</template>
