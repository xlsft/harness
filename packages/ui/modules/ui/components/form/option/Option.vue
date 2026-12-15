<script setup lang="ts">
import type { IconName } from '../../../utils/icons'

const props = withDefaults(defineProps<{
  role?: 'option' | 'radio'
  selected?: boolean
  disabled?: boolean
  icon?: IconName
  label?: string
  description?: string
  value?: string
}>(), { role: 'option' })

function navigate(event: KeyboardEvent) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
  const radio = props.role === 'radio'
  const trigger = event.currentTarget as HTMLButtonElement
  const group = trigger.closest(radio ? '[role=radiogroup]' : '[role=listbox]')
  if (!group) return
  const options = Array.from(group.querySelectorAll<HTMLButtonElement>(`button[role=${props.role}]:not([disabled])`))
  const current = options.indexOf(trigger)
  if (current < 0) return
  let index: number
  switch (event.key) {
    case 'Home':
      index = 0
      break
    case 'End':
      index = options.length - 1
      break
    case 'ArrowDown':
    case 'ArrowRight':
      index = (current + 1) % options.length
      break
    case 'ArrowUp':
    case 'ArrowLeft':
      index = (current + options.length - 1) % options.length
      break
    default: return
  }
  event.preventDefault()
  const next = options[index]!
  next.focus()
  if (radio && next !== trigger) next.click()
}
</script>

<template>
  <button
    type="button"
    :role="role"
    :aria-selected="role === 'option' ? selected : undefined"
    :aria-checked="role === 'radio' ? selected : undefined"
    :aria-disabled="disabled || undefined"
    :disabled="disabled"
    :tabindex="role === 'radio' && !selected ? -1 : undefined"
    class="flex w-full min-w-0 items-center gap-2.5 border-l-2 px-2.5 py-1.5 text-left focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:text-muted"
    :class="selected ? 'border-accent bg-raised text-strong' : 'border-transparent text-toned enabled:hover:bg-raised enabled:hover:text-strong'"
    @keydown="navigate"
  >
    <UiIcon
      v-if="icon"
      :name="icon"
      :size="14"
      class="text-muted"
    />
    <slot>
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate"><slot name="label">{{ label }}</slot></span>
        <span
          v-if="description"
          class="text-[11px] wrap-anywhere text-muted"
        >{{ description }}</span>
      </span>
    </slot>
    <span
      v-if="value"
      class="max-w-1/2 truncate text-[11px] text-muted"
      :title="value"
    >{{ value }}</span>
  </button>
</template>
