<script setup lang="ts">
defineProps<{ name: string, logo?: string, icon?: 'box' | 'mic' | 'speaker' | 'server', dim?: boolean, status?: string }>()
</script>

<template>
  <button
    type="button"
    class="set-tile flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
    aria-haspopup="dialog"
  >
    <UiMonogram
      :text="logo"
      :icon="icon ?? 'box'"
      :dim="dim"
    />
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span
        class="truncate text-sm font-medium text-strong"
        :title="name"
      >{{ name }}</span>
      <span class="set-desc"><slot /></span>
    </span>
    <span
      v-if="status"
      class="text-xs text-muted"
    >{{ status }}</span>
    <UiIcon
      name="right"
      :size="14"
      class="text-muted"
    />
  </button>
</template>
