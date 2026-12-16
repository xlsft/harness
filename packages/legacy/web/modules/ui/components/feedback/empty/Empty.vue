<script setup lang="ts">
import type { IconName } from '../../../utils/icons'

defineProps<{
  variant?: 'inline' | 'panel'
  tone?: 'muted' | 'error'
  title: string
  description?: string
  icon?: IconName
}>()
</script>

<template>
  <div
    class="min-w-0 text-xs wrap-anywhere text-muted"
    :class="[
      variant === 'panel' && 'flex min-h-0 flex-1 flex-col items-center justify-center-safe gap-2 overflow-auto p-4 text-center',
      variant !== 'panel' && icon && 'flex flex-col items-center gap-3 py-10 text-center'
    ]"
  >
    <span
      v-if="icon"
      class="flex shrink-0 items-center justify-center"
      :class="variant !== 'panel' && 'size-14 rounded-full border border-line'"
    >
      <UiIcon
        :name="icon"
        :size="26"
      />
    </span>
    <p
      class="m-0"
      :role="tone === 'error' ? 'alert' : undefined"
      :class="{
        'font-display text-sm text-strong': variant === 'panel' && !tone,
        'text-sm': variant !== 'panel' && icon,
        'text-bad': tone === 'error'
      }"
    >
      {{ title }}
    </p>
    <p
      v-if="description"
      class="m-0 max-w-sm"
      :class="variant === 'panel' ? 'text-muted' : 'text-dimmed'"
    >
      {{ description }}
    </p>
    <slot />
  </div>
</template>
