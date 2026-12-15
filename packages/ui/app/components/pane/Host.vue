<script setup lang="ts">
import { hasKeyboardOverlay } from '~/lib/a11y/keyboard'
import type { SessionState } from '~/lib/session/types'
import { PANE_VIEWS } from '~/lib/panes/views'
import { PANE_REGISTRY, type PaneName } from '~/lib/panes/registry'
import type { PanelControls } from '~~/modules/ui/types'
import { isDesktop } from '~~/modules/platform/desktop'

const props = defineProps<{ pane: PaneName, session: SessionState }>()
const { menu, closePane } = usePanes()
const { drag, startDrag } = usePaneLayout()

const definition = computed(() => PANE_REGISTRY[props.pane])

const { isFull, enter, leave } = usePaneFullscreen()
const full = computed(() => definition.value.controls !== false && isFull(props.session.meta.id, props.pane))
const controls = computed<PanelControls | undefined>(() => {
  if (definition.value.controls === false) return
  return {
    close: () => closePane(props.pane),
    expand: full.value ? undefined : () => enter(props.session.meta.id, props.pane)
  }
})
const desktop = isDesktop()
// A plugin pane is titled by what it shows.
const { open: pluginOpen } = usePluginPane()
const pluginTitle = computed(() => pluginOpen.value[props.session.meta.id]?.title ?? '')

watch(full, (shown, _, onCleanup) => {
  if (!shown || typeof document === 'undefined') return
  function onEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || event.isComposing) return
    if (hasKeyboardOverlay()) return
    event.preventDefault()
    leave(props.session.meta.id)
  }
  // Handle the bubbling event after local controls and before the window's turn shortcut.
  document.addEventListener('keydown', onEscape)
  onCleanup(() => document.removeEventListener('keydown', onEscape))
}, { immediate: true })

// The panel owns the height and wrapping of its handle. Keep text selection native.
function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || !(event.target instanceof Element)) return
  if (event.target.closest('input, textarea, select, [contenteditable]')) return
  if (event.target.closest('[data-panel-header]')) startDrag(props.pane, event)
}

const region = computed(() => drag.value?.target === props.pane ? drag.value.region : null)

// The highlighted part of the target: the half the dragged pane will take, or the whole pane for a swap.
const highlight = computed(() => ({
  left: 'inset-y-0 left-0 w-1/2',
  right: 'inset-y-0 right-0 w-1/2',
  top: 'inset-x-0 top-0 h-1/2',
  bottom: 'inset-x-0 bottom-0 h-1/2',
  center: 'inset-0'
}[region.value ?? 'center']))
</script>

<template>
  <div
    class="min-h-0 min-w-0 overflow-hidden bg-default"
    :class="[full ? 'fixed inset-0 z-40 flex flex-col' : 'relative size-full', drag?.src === pane && 'opacity-50']"
    :data-pane="pane"
    @pointerdown="full ? undefined : onPointerDown($event)"
  >
    <!-- Full screen: this bar goes back and, in the desktop app, drags the window, clear of its window buttons. -->
    <header
      v-if="full"
      data-tauri-drag-region
      class="flex h-11 shrink-0 items-center gap-1.5 border-b border-default pr-4"
      :class="desktop ? 'pl-[92px]' : 'pl-2'"
    >
      <UiIconButton
        icon="arrow-left"
        :label="tt('Back')"
        kbd="esc"
        @click="leave(session.meta.id)"
      />
      <h2
        data-tauri-drag-region
        class="m-0 min-w-0 flex-1 self-stretch truncate font-display text-[13.5px] leading-[44px] font-semibold text-strong"
      >
        {{ pane === 'plugin' ? pluginTitle || definition.title() : definition.title() }}
      </h2>
    </header>
    <component
      :is="PANE_VIEWS[pane]"
      :class="full && 'min-h-0 flex-1'"
      :controls="controls"
      :session="session"
      v-bind="definition.settingsMenu ? { menu } : {}"
    />
    <div
      v-if="region"
      class="pointer-events-none absolute z-50 border border-primary bg-primary/15 transition-all duration-100"
      :class="highlight"
    />
  </div>
</template>
