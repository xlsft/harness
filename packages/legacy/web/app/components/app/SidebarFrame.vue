<script setup lang="ts">
import type { useSidebarHistory } from '~/composables/navigation/useSidebarHistory'

defineProps<{ desktop?: boolean, history: ReturnType<typeof useSidebarHistory>['value'], searchKeys?: string }>()
const emit = defineEmits<{ toggle: [], search: [] }>()
const collapsed = defineModel<boolean>('collapsed', { required: true })
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <UDashboardSidebar
    id="sessions"
    v-model:collapsed="collapsed"
    v-model:open="open"
    collapsible
    resizable
    :collapsed-size="0"
    :default-size="240"
    :min-size="220"
    :max-size="440"
    :toggle="false"
    :ui="{
      // The desktop app keeps the column at any window width (half a screen is still a desktop); a narrow browser
      // tab gets the slide-over menu instead, without Nuxt UI's empty header row (ours is the top row below).
      root: ['bg-default border-e border-(--ui-divider) min-w-0 data-[collapsed=true]:hidden', desktop && 'flex'],
      header: 'hidden',
      body: 'p-0 gap-0 overflow-hidden sm:px-0',
      footer: 'h-[46px] gap-[9px] border-t border-default py-0 pr-2.5 pl-3.5 sm:px-3.5',
      content: ['bg-default rounded-none max-w-[240px]', desktop && 'hidden'],
      overlay: desktop ? 'hidden' : '',
      // The border is the divider; the handle only widens the grab area and lights up while used.
      handle: 'relative z-10 -ml-px w-px bg-transparent transition-colors hover:bg-primary data-[dragging=true]:bg-primary'
    }"
    :aria-label="tt('Sessions')"
  >
    <!-- Top row: drags the window in the desktop app, and leaves room for the macOS window buttons there. -->
    <div
      data-tauri-drag-region
      class="flex h-11 shrink-0 items-center gap-0.5 border-b border-default pr-2"
      :class="desktop ? 'pl-[84px]' : 'pl-3'"
    >
      <UiIconButton
        icon="sidebar"
        :label="tt('Toggle sidebar')"
        kbd="meta+b"
        @click="emit('toggle')"
      />
      <AppBuild
        v-if="desktop"
        class="pointer-events-none"
      />
      <span
        data-tauri-drag-region
        class="flex-1 self-stretch"
      />
      <UiIconButton
        v-for="direction in history"
        :key="direction.label"
        icon="right"
        :size="26"
        :icon-size="14"
        :label="direction.label"
        :class="direction.reverse && '[&_svg]:rotate-180'"
        :disabled="direction.disabled"
        @click="direction.go"
      />
    </div>

    <div class="@container flex h-9 shrink-0 items-center gap-0.5 pr-3 pl-3.5">
      <AppBrand sidebar>
        <UiWordmark class="hidden h-3 w-auto shrink-0 text-strong @[164px]:block" />
        <UiMark
          :width="18"
          class="shrink-0 @[164px]:hidden"
        />
      </AppBrand>
      <span class="flex-1" />
      <UiIconButton
        icon="search"
        :label="tt('Search')"
        :kbd="searchKeys"
        @click="emit('search')"
      />
    </div>
    <slot />
    <template #footer>
      <slot name="footer" />
    </template>
  </UDashboardSidebar>
</template>
