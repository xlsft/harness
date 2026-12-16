<script setup lang="ts">
import type { SessionState } from '~/lib/session/types'
import { paneActions } from '~/lib/panes/registry'

defineProps<{ session: SessionState }>()

const { isOpen, menu, togglePane } = usePanes()
const toolsOpen = ref<boolean>(menu.value === 'tools')

const buttons = computed(() => paneActions('header'))
</script>

<template>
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
    :class="!b.compact ? 'max-sm:hidden @max-[640px]:hidden' : ''"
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
</template>
