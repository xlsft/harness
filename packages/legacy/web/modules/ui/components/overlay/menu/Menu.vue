<script setup lang="ts">
import { resolveListIndex } from '../../../utils/navigation'
import { computed, onBeforeUnmount, shallowRef, useTemplateRef, watchPostEffect } from 'vue'
import type { IconName } from '../../../utils/icons'

const props = withDefaults(defineProps<{
  label: string
  icon?: IconName
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  portal?: boolean
  preserveFocus?: boolean
  submenu?: { title?: string, icon?: IconName, disabled?: boolean, danger?: boolean, value?: string }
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

const trigger = shallowRef<HTMLElement>()
const MENU_CLOSE_DELAY = 180
let keyboard = false
let timer: ReturnType<typeof setTimeout> | undefined

// A context menu follows a viewport point. Button menus use the actual trigger.
const anchor = computed(() => {
  if (props.submenu) return trigger.value
  const point = props.point
  if (!point) return
  return { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) }
})

const methods = {
  cancel() {
    clearTimeout(timer)
  },
  leave() {
    if (!props.submenu) return
    methods.cancel()
    timer = setTimeout(() => {
      if (!panel.value?.contains(document.activeElement)) open.value = false
    }, MENU_CLOSE_DELAY)
  },
  show(event: MouseEvent | KeyboardEvent) {
    if (props.submenu?.disabled || !(event.currentTarget instanceof HTMLElement)) return
    methods.cancel()
    trigger.value = event.currentTarget
    keyboard = event.type === 'keydown' || (event.type === 'click' && !event.detail)
    open.value = true
    if (keyboard) methods.first()
  },
  first() {
    panel.value?.querySelector<HTMLElement>('button[role^="menuitem"]:not([disabled])')?.focus()
  },
  focus(event: Event) {
    if (props.preserveFocus || props.submenu) event.preventDefault()
    if (props.submenu && keyboard) methods.first()
  },
  navigate(event: KeyboardEvent) {
    if (!panel.value || !(event.target instanceof Element)) return
    if (event.target.closest('input, textarea, [contenteditable]') && (event.key !== 'Tab' || panel.value.contains(event.target))) return
    if (props.submenu && event.key === 'ArrowLeft') {
      event.preventDefault()
      event.stopPropagation()
      open.value = false
      trigger.value?.focus({ preventScroll: true })
      return
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') return
    const items = Array.from(panel.value.querySelectorAll<HTMLElement>('button[role^="menuitem"]:not([disabled])'))
    const current = items.findIndex(item => item.contains(event.target as Node))
    const key = event.key === 'Tab' && current < 0 ? (event.shiftKey ? 'End' : 'Home') : event.key
    const next = resolveListIndex(key, current, items.length)
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    items[next]?.focus()
  }
}

onBeforeUnmount(methods.cancel)

// Defer focus until keyboard navigation so a pointer menu keeps the browser selection.
watchPostEffect((cleanup) => {
  if (!props.preserveFocus || !open.value || !panel.value) return
  document.addEventListener('keydown', methods.navigate)
  cleanup(() => document.removeEventListener('keydown', methods.navigate))
})
</script>

<template>
  <UiMenuItem
    v-if="submenu"
    v-bind="submenu"
    sub
    aria-haspopup="menu"
    :aria-expanded="open"
    :highlight="open"
    @pointerenter="methods.show"
    @pointerleave="methods.leave"
    @mousedown.prevent
    @click="methods.show"
    @keydown.right.stop.prevent="methods.show"
  >
    {{ label }}
  </UiMenuItem>
  <UPopover
    v-model:open="open"
    :reference="anchor"
    :portal="portal"
    :content="{
      side: submenu ? 'right' : side,
      align: submenu ? 'start' : align,
      sideOffset: submenu ? 7 : 4,
      collisionPadding: 8,
      prioritizePosition: true,
      sticky: 'always',
      alignFlip: !submenu,
      onOpenAutoFocus: methods.focus
    }"
  >
    <template
      v-if="!point && !submenu"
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
        class="menu-panel max-h-[calc(100dvh-16px)] overflow-y-auto overscroll-contain wrap-anywhere text-left"
        :class="[
          submenu ? 'max-w-[calc(50vw-10px)]' : 'max-w-[calc(100vw-16px)] has-[[aria-haspopup=menu]]:max-w-[calc(50vw-10px)]',
          { sm: 'w-44', md: 'w-56', lg: 'w-64', xl: 'w-[340px]', xxl: 'w-[420px]' }[size]
        ]"
        @pointerenter="methods.cancel"
        @pointerleave="methods.leave"
        @keydown="methods.navigate"
      >
        <slot />
      </div>
    </template>
  </UPopover>
</template>
