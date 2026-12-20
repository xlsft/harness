<script setup lang="ts">
import UiMenu from '../../overlay/menu/Menu.vue'
import type { PanelControls } from '../../../types'

export type { PanelControls } from '../../../types'

defineProps<{
  label: string
  title?: string
  controls?: PanelControls
  menuLabel?: string
  closeLabel?: string
  addLabel?: string
  refresh?: { label: string, disabled?: boolean, pending?: boolean }
  wrapActions?: boolean
  toolbarSize?: 'sm' | 'md'
}>()

const emit = defineEmits<{ add: [], refresh: [] }>()
const menuOpen = defineModel<boolean>('menuOpen', { default: false })
</script>

<template>
  <section
    :aria-label="label"
    class="@container/panel relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-default"
  >
    <header
      data-panel-header
      class="flex shrink-0 items-stretch border-b border-line pr-1.5 @max-xs/panel:pr-0"
      :class="[
        wrapActions ? 'min-h-11 flex-wrap gap-y-1.5 py-1.5' : 'h-11',
        $slots.tabs && '@max-xs/panel:h-auto @max-xs/panel:flex-wrap'
      ]"
    >
      <div
        v-if="title || $slots.title"
        class="flex min-w-0 items-center gap-1.5 px-3 font-display text-sm text-strong"
        :class="[
          wrapActions && 'grow basis-64',
          $slots.tabs && '@max-xs/panel:w-0 @max-xs/panel:grow @max-xs/panel:px-1.5 @max-xs/panel:text-xs'
        ]"
      >
        <slot name="title">
          <span class="truncate">{{ title }}</span>
        </slot>
      </div>
      <span
        v-else-if="$slots.tabs"
        class="hidden w-0 min-w-0 grow truncate px-1.5 font-display text-xs text-strong @max-xs/panel:block @max-xs/panel:self-center"
      >{{ label }}</span>
      <div
        v-if="$slots.tabs || addLabel"
        class="flex min-w-0 border-line"
        :class="$slots.tabs && '@max-xs/panel:order-last @max-xs/panel:w-full @max-xs/panel:has-[button]:h-9 @max-xs/panel:has-[button]:border-t'"
      >
        <slot name="tabs" />
        <button
          v-if="addLabel"
          type="button"
          :aria-label="addLabel"
          :title="addLabel"
          class="flex w-9 shrink-0 items-center justify-center border-r border-line text-muted hover:bg-hover hover:text-strong focus-visible:outline-accent"
          @click="emit('add')"
        >
          <UiIcon name="plus" />
        </button>
      </div>
      <div
        class="ml-auto flex shrink-0 items-center"
        :class="wrapActions ? 'max-w-full flex-wrap justify-end gap-2 px-1.5' : 'gap-0.5 @max-xs/panel:min-h-[calc(--spacing(11)-1px)] @max-xs/panel:gap-0'"
      >
        <UiIconButton
          v-if="refresh"
          :size="30"
          icon="refresh"
          :label="refresh.label"
          :disabled="refresh.disabled"
          :aria-busy="refresh.pending"
          :class="refresh.pending && 'text-muted'"
          @click="emit('refresh')"
        />
        <slot name="actions" />
        <UiMenu
          v-if="menuLabel && $slots.menu"
          v-model:open="menuOpen"
          :label="menuLabel"
        >
          <slot name="menu" />
        </UiMenu>
        <UiIconButton
          v-if="controls?.expand"
          :size="30"
          icon="full"
          :label="tt('Open full screen')"
          @click="controls.expand()"
        />
        <UiIconButton
          v-if="controls"
          :size="30"
          icon="close"
          :label="closeLabel || tt('Close')"
          @click="controls.close()"
        />
      </div>
    </header>
    <div
      v-if="$slots.toolbar"
      class="flex h-11 shrink-0 items-center border-b border-line px-2"
      :class="toolbarSize === 'sm' ? 'gap-1' : 'gap-2'"
    >
      <slot name="toolbar" />
    </div>
    <slot />
  </section>
</template>
