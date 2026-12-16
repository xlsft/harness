<script setup lang="ts">
import type { IconName } from '../../../utils/icons'

const CARD_TONES = { default: 'border-default', accent: 'border-accent', info: 'border-cyan' }

withDefaults(defineProps<{
  variant?: 'default' | 'flush'
  tone?: keyof typeof CARD_TONES
  icon?: IconName
  title?: string
  status?: string
}>(), { tone: 'default' })
</script>

<template>
  <div
    class="min-w-0 border bg-surface text-[12.5px]"
    :class="CARD_TONES[tone]"
  >
    <div
      v-if="icon || title || status || $slots.header || $slots.trailing"
      class="flex min-w-0 items-center gap-2 border-b border-default px-3 py-2"
    >
      <UiIcon
        v-if="icon"
        :name="icon"
        class="text-accent"
      />
      <span
        v-if="title"
        class="min-w-0 wrap-anywhere text-strong"
      >{{ title }}</span>
      <slot name="header" />
      <span
        v-if="status"
        class="ml-auto shrink-0 text-[11px] text-muted"
      >{{ status }}</span>
      <div
        v-if="$slots.trailing"
        class="ml-auto flex shrink-0 items-center gap-1"
      >
        <slot name="trailing" />
      </div>
    </div>
    <slot v-if="variant === 'flush'" />
    <div
      v-else
      class="flex min-w-0 flex-col gap-2.5 px-3 py-2.5"
    >
      <slot />
    </div>
    <div
      v-if="$slots.footer"
      class="flex flex-col gap-2 border-t border-default px-3 py-2"
    >
      <slot name="footer" />
    </div>
  </div>
</template>
