<script setup lang="ts">
import { resolveListIndex } from '../../../utils/navigation'
import { computed, useTemplateRef, watchPostEffect } from 'vue'
import type { IconName } from '../../../utils/icons'

const props = withDefaults(defineProps<{
  label: string
  icon?: IconName
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  portal?: boolean
  preserveFocus?: boolean
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'xxl'
  point?: { x: number, y: number }
}>(), {
  icon: 'more',
  side: 'bottom',
  portal: true,
  size: 'md',
  align: 'end'
})
const open = defineModel<boolean>('open', { default: false })

const panel = useTemplateRef<HTMLElement>('panel')

// A context menu follows a viewport point. Button menus use the actual trigger.
const anchor = computed(() => {
  const point = props.point
  if (!point) return
  return { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) }
})

const methods = {
  focus(event: Event) {
    if (props.preserveFocus) event.preventDefault()
  },
  navigate(event: KeyboardEvent) {
    if (!panel.value || !(event.target instanceof Element)) return
    if (event.target.closest('input, textarea, [contenteditable]') && (event.key !== 'Tab' || panel.value.contains(event.target))) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') return
    const items = Array.from(panel.value.querySelectorAll<HTMLElement>('button[role^="menuitem"]:not([disabled])'))
    const current = items.findIndex(item => item.contains(event.target as Node))
    const key = event.key === 'Tab' && current < 0 ? (event.shiftKey ? 'End' : 'Home') : event.key
    const next = resolveListIndex(key, current, items.length)
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    items[next]?.focus({ preventScroll: true })
  }
}

// Defer focus until keyboard navigation so a pointer menu keeps the browser selection.
watchPostEffect((cleanup) => {
  if (!props.preserveFocus || !open.value || !panel.value) return
  document.addEventListener('keydown', methods.navigate)
  cleanup(() => document.removeEventListener('keydown', methods.navigate))
})
</script>

<template>
  <UPopover
    v-model:open="open"
    :reference="anchor"
    :portal="portal"
    :content="{ side, align, sideOffset: 4, collisionPadding: 8, onOpenAutoFocus: methods.focus }"
  >
    <template
      v-if="!point"
      #default
    >
      <slot
        name="trigger"
        :open="open"
      >
        <UiIconButton
          :size="30"
          :icon="icon"
          :label="label"
          :pressed="open"
          white
        />
      </slot>
    </template>
    <template #content>
      <div
        ref="panel"
        role="menu"
        :aria-label="label"
        class="menu-panel max-w-[calc(100vw-16px)] overflow-y-auto text-left"
        :class="{ sm: 'w-44', md: 'w-56', lg: 'w-64', xl: 'w-[340px]', xxl: 'w-[420px]' }[size]"
        @keydown="methods.navigate"
      >
        <slot />
      </div>
    </template>
  </UPopover>
</template>
