<script setup lang="ts">
import { useTemplateRef } from 'vue'

/** Only the host decides which workspace commands the current panel supports. */
export interface PanelControls {
  close: () => void
  expand?: () => void
}

defineProps<{
  label: string
  title?: string
  controls?: PanelControls
  closeLabel?: string
  tabsLabel?: string
  addLabel?: string
}>()

const emit = defineEmits<{ add: [] }>()
const root = useTemplateRef<HTMLElement>('root')

defineExpose({ bounds: () => root.value?.getBoundingClientRect() })
</script>

<template>
  <section
    ref="root"
    :aria-label="label"
    class="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-default"
  >
    <header
      data-panel-header
      class="flex h-11 shrink-0 items-stretch border-b border-line pr-1.5"
    >
      <div
        v-if="title || $slots.title"
        class="flex min-w-0 items-center gap-1.5 px-3 font-display text-sm text-strong"
      >
        <slot name="title">
          <span class="truncate">{{ title }}</span>
        </slot>
      </div>
      <div
        v-if="$slots.tabs"
        role="tablist"
        :aria-label="tabsLabel || label"
        class="flex min-w-0 items-stretch overflow-x-auto"
      >
        <slot name="tabs" />
      </div>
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
      <div class="ml-auto flex shrink-0 items-center gap-0.5">
        <slot name="actions" />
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
    <slot />
  </section>
</template>
