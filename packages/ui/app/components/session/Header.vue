<script setup lang="ts">
// Session header (Main.dc.html): title, pane toggles and the tools menu (HeaderMenu.dc.html).
import { isDesktop } from '~~/modules/platform/desktop'
import type { SessionState } from '~/lib/session/types'
import { paneActions } from '~/lib/panes/registry'

defineProps<{ session: SessionState }>()

const { isOpen, menu, togglePane } = usePanes()
const collapsed = useState('sidebar-collapsed', () => false)
// In the desktop app the header drags the window and, with the sidebar collapsed, makes room for the window buttons.
const desktop = isDesktop()
const sidebarOpen = useState('sidebar-open', () => false)
const toolsOpen = ref(menu.value === 'tools')

const buttons = computed(() => paneActions('header'))
</script>

<template>
  <header
    data-tauri-drag-region
    class="relative flex h-11 shrink-0 flex-nowrap items-center gap-1.5 border-b border-default pr-4"
    :class="desktop ? (collapsed ? 'pl-[92px]' : 'pl-4 max-lg:pl-[92px]') : 'pl-4'"
  >
    <!-- The column comes back on click. On a narrow web tab the sidebar is a slide-over, opened by Sessions, so
         showing this one there would be a button that does nothing. -->
    <UiIconButton
      v-if="collapsed"
      icon="sidebar"
      :label="tt('Show sidebar')"
      class="-ml-2"
      :class="desktop ? '' : 'max-lg:hidden'"
      @click="collapsed = false"
    />
    <UiIconButton
      v-if="!desktop"
      icon="sidebar"
      :label="tt('Sessions')"
      class="-ml-2 lg:hidden"
      @click="sidebarOpen = true"
    />
    <h1
      data-tauri-drag-region
      class="m-0 min-w-0 truncate font-display text-[13.5px] font-semibold text-strong"
    >
      {{ session.meta.title }}
    </h1>
    <UiIcon
      name="down"
      class="shrink-0 text-muted"
    />
    <span
      data-tauri-drag-region
      class="flex-1 self-stretch"
    />
    <UiIconButton
      v-for="b in buttons"
      :key="b.pane"
      :icon="b.icon"
      :label="b.label"
      :kbd="b.kbd"
      :active="isOpen(b.pane)"
      :class="b.pane !== 'details' && b.pane !== 'terminal' ? 'max-sm:hidden @max-[640px]:hidden' : ''"
      @click="togglePane(b.pane)"
    />
    <UiMenu
      v-model:open="toolsOpen"
      :label="tt('Tools')"
      size="lg"
    >
      <template #trigger>
        <UiIconButton
          icon="more"
          :label="tt('More tools')"
          aria-haspopup="menu"
          :aria-expanded="toolsOpen"
          :active="toolsOpen"
          :pressed="toolsOpen"
        />
      </template>
      <ComposerTools @select="toolsOpen = false" />
    </UiMenu>
  </header>
</template>
