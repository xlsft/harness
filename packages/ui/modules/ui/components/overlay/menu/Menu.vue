<script setup lang="ts">
import { computed } from 'vue'
import type { IconName } from '../../../utils/icons'

const props = withDefaults(defineProps<{
  label: string
  icon?: IconName
  align?: 'start' | 'end'
  point?: { x: number, y: number }
}>(), {
  icon: 'more',
  align: 'end'
})
const open = defineModel<boolean>('open', { default: false })

// A context menu follows a viewport point. Button menus use the actual trigger.
const anchor = computed(() => {
  const point = props.point
  if (!point) return
  return { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) }
})

function navigate(event: KeyboardEvent) {
  if (!(event.currentTarget instanceof HTMLElement)) return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button[role^="menuitem"]:not([disabled])'))
  if (!items.length) return
  const index = items.indexOf(event.target as HTMLElement)
  const last = items.length - 1
  const positions: Record<string, number> = {
    ArrowDown: index === last ? 0 : index + 1,
    ArrowUp: index <= 0 ? last : index - 1,
    Home: 0,
    End: last
  }
  const next = positions[event.key]
  if (next === undefined) return
  event.preventDefault()
  event.stopPropagation()
  items[next]?.focus()
}
</script>

<template>
  <UPopover
    v-model:open="open"
    :reference="anchor"
    :content="{ side: 'bottom', align, sideOffset: 4, collisionPadding: 8 }"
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
        role="menu"
        :aria-label="label"
        class="menu-panel w-56 max-w-full overflow-y-auto text-left"
        @keydown="navigate"
      >
        <slot />
      </div>
    </template>
  </UPopover>
</template>
