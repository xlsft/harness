<script setup lang="ts">
import { useSidebarControls } from '~/composables/navigation/useSidebarControls'

defineProps<{ title?: string, bordered?: boolean }>()
const { collapsed, sidebarOpen, overlay, inset } = useSidebarControls()
</script>

<template>
  <header
    data-tauri-drag-region
    class="flex h-11 shrink-0 items-center gap-1.5 border-b pr-4"
    :class="[inset, bordered ? 'border-default' : 'border-transparent']"
  >
    <UiIconButton
      v-if="collapsed"
      icon="sidebar"
      :label="tt('Show sidebar')"
      class="-ml-2"
      :class="overlay && 'max-lg:hidden'"
      @click="collapsed = false"
    />
    <UiIconButton
      v-if="overlay"
      icon="sidebar"
      :label="tt('Sessions')"
      class="-ml-2 lg:hidden"
      @click="sidebarOpen = true"
    />
    <slot>
      <span
        v-if="title"
        data-tauri-drag-region
        class="text-[12.5px] text-muted"
      >{{ title }}</span>
    </slot>
  </header>
</template>
