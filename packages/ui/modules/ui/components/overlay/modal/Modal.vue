<script setup lang="ts">
defineOptions({ inheritAttrs: false })
defineProps<{
  open: boolean
  label: string
  as?: 'form' | 'div'
  placement?: 'center' | 'top' | 'window'
  appear?: boolean
}>()
const emit = defineEmits<{
  dismiss: [source: 'backdrop' | 'escape']
  afterLeave: []
}>()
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
        class="fixed inset-0 z-40 flex justify-center bg-ground/60"
        :class="{
          'items-start px-6 pt-[12vh]': placement === 'top',
          'items-center px-6 pt-[52px] pb-6 max-sm:p-0': placement === 'window',
          'items-center p-6': !placement || placement === 'center'
        }"
        @pointerdown.self="emit('dismiss', 'backdrop')"
      >
        <slot name="backdrop" />
        <component
          :is="as ?? 'div'"
          role="dialog"
          aria-modal="true"
          :aria-label="label"
          class="flex flex-col rounded-panel border border-line-strong"
          v-bind="$attrs"
        >
          <slot />
        </component>
      </div>
    </Transition>
  </Teleport>
</template>
