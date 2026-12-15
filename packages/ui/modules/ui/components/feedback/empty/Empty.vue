<script setup lang="ts">
import type { IconName } from '../../../utils/icons'

defineProps<{
  title: string
  description?: string
  icon?: IconName
}>()
</script>

<template>
  <div
    class="min-w-0 text-xs wrap-anywhere text-muted"
    :class="icon && 'flex flex-col items-center gap-3 py-10 text-center'"
  >
    <span
      v-if="icon"
      class="flex size-14 items-center justify-center rounded-full border border-line"
    >
      <UiIcon
        :name="icon"
        :size="26"
      />
    </span>
    <p
      class="m-0"
      :class="icon && 'text-sm'"
    >
      {{ title }}
    </p>
    <p
      v-if="description"
      class="m-0 max-w-sm text-dimmed"
    >
      {{ description }}
    </p>
    <slot />
  </div>
</template>
