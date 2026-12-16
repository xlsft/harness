<script setup lang="ts">
import { FocusScope } from 'reka-ui'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  open: boolean
  label: string
  as?: 'form' | 'div'
  placement?: 'center' | 'top' | 'window' | 'fullscreen'
  initialFocus?: 'dialog' | 'first'
  appear?: boolean
}>()
const emit = defineEmits<{
  dismiss: [source: 'backdrop' | 'escape']
  afterLeave: []
}>()

// Focusing the first action can open its tooltip or preselect a destructive command.
function focus(event: Event) {
  if (props.initialFocus === 'first' || !(event.target instanceof HTMLElement)) return
  event.preventDefault()
  event.target.focus({ preventScroll: true })
}

function escape(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  if (document.querySelector('[data-reka-popper-content-wrapper]')) return
  event.preventDefault()
  event.stopPropagation()
  emit('dismiss', 'escape')
}
</script>

<template>
  <Teleport to="body">
    <Transition
      name="h-modal"
      :appear="appear"
      @after-leave="emit('afterLeave')"
    >
      <div
        v-if="open"
        class="fixed inset-0 flex justify-center"
        :class="{
          'z-50 bg-black/85': placement === 'fullscreen',
          'z-40 bg-ground/60': placement !== 'fullscreen',
          'items-start px-6 pt-[12vh]': placement === 'top',
          'items-center px-6 pt-[52px] pb-6 max-sm:p-0': placement === 'window',
          'items-center p-3 sm:p-6': !placement || placement === 'center'
        }"
        @pointerdown.self="emit('dismiss', 'backdrop')"
      >
        <slot name="backdrop" />
        <FocusScope
          :as="as"
          trapped
          loop
          data-state="open"
          role="dialog"
          aria-modal="true"
          :aria-label="label"
          class="flex min-w-0 flex-col outline-none"
          :class="placement === 'fullscreen' ? 'relative size-full outline-none' : 'rounded-panel border border-line-strong bg-default'"
          v-bind="$attrs"
          @mount-auto-focus="focus"
          @keydown.esc="escape"
        >
          <slot />
        </FocusScope>
      </div>
    </Transition>
  </Teleport>
</template>
