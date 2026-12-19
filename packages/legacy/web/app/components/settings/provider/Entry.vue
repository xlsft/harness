<script setup lang="ts">
defineProps<{ name: string, logo?: string, mask?: string, icon?: 'box' | 'server' | 'agent' | 'plus' | 'speaker' | 'mic', status?: string, footer?: boolean }>()
</script>

<template>
  <button
    type="button"
    class="flex w-full shrink-0 items-center gap-3 text-left hover:bg-hover focus-visible:bg-hover"
    :class="footer ? 'border-t border-line px-5 py-3' : 'rounded-control p-2'"
  >
    <span
      v-if="mask"
      aria-hidden="true"
      class="flex size-7 shrink-0 items-center justify-center rounded-control border border-line bg-raised text-strong"
    >
      <span
        class="size-4 bg-current [mask-position:center] [mask-repeat:no-repeat] [mask-size:contain]"
        :style="{ maskImage: mask }"
      />
    </span>
    <UiMonogram
      v-else
      :text="logo"
      :icon="icon ?? 'box'"
    />
    <span class="min-w-0 flex-1">
      <span class="block truncate text-sm text-strong">{{ name }}</span>
      <span
        v-if="$slots.description"
        class="block text-xs wrap-break-word text-muted empty:hidden"
        aria-live="polite"
      ><slot name="description" /></span>
    </span>
    <span
      v-if="status"
      class="flex items-center gap-1.5 text-xs text-muted"
    ><span class="size-2 rounded-chip bg-accent" />{{ status }}</span>
    <slot />
    <UiIcon
      name="right"
      :size="14"
      class="text-muted"
    />
  </button>
</template>
