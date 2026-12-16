<script setup lang="ts">
import { useSidebarControls } from '~/composables/navigation/useSidebarControls'

withDefaults(defineProps<{
  title?: string
  bordered?: boolean
  navigation?: 'sidebar' | 'back' | 'none'
}>(), { navigation: 'sidebar' })
const emit = defineEmits<{ back: [] }>()
const { collapsed, sidebarOpen, overlay, inset, fullInset } = useSidebarControls()
</script>

<template>
  <header
    data-tauri-drag-region
    class="flex h-11 shrink-0 items-center gap-1.5 border-b pr-4"
    :class="[navigation === 'back' ? fullInset : inset, bordered ? 'border-default' : 'border-transparent']"
  >
    <UiIconButton
      v-if="navigation === 'back'"
      icon="arrow-left"
      :label="tt('Back')"
      kbd="esc"
      @click="emit('back')"
    />
    <template v-else-if="navigation === 'sidebar'">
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
    </template>
    <AppBuild
      v-if="!overlay && (collapsed || navigation === 'back')"
      class="pointer-events-none"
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
