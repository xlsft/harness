<script setup lang="ts">
import type { IconName } from '~~/modules/ui/utils/icons'

withDefaults(defineProps<{
  role?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio'
  checked?: boolean
  description?: string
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
  description: '',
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
  <button
    type="button"
    :disabled="disabled"
    :role="role"
    :aria-checked="role === 'menuitem' ? undefined : checked"
    :aria-disabled="disabled || undefined"
    class="flex w-full items-center border-l-2 px-2.5 py-1.5 text-left focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-accent enabled:cursor-pointer disabled:cursor-default"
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
    <span
      v-if="description"
      class="flex min-w-0 flex-col gap-px wrap-anywhere whitespace-normal"
    >
      <span><slot /></span>
      <span class="text-xs text-muted">{{ description }}</span>
    </span>
    <slot v-else />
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
  </button>
</template>
