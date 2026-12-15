<script setup lang="ts">
defineProps<{ title: string, description: string, action?: string, dim?: boolean }>()
const open = defineModel<boolean>('open')
</script>

<template>
  <div class="flex flex-col">
    <div class="flex items-center gap-3 px-3 py-2.5">
      <SettingsMonogram
        icon="plus"
        :dim="dim"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="text-[12.5px] text-strong">{{ title }}</span>
        <span class="truncate text-[11.5px] text-muted">{{ description }}</span>
      </span>
      <UiButton
        v-if="action && !open"
        size="sm"
        @click="open = true"
      >
        <UiIcon
          name="plus"
          :size="12"
        />{{ action }}
      </UiButton>
    </div>
    <slot v-if="open" />
  </div>
</template>
