<script setup lang="ts">
defineProps<{ label: string, footer?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const shown = ref(true)
function close() {
  shown.value = false
}
defineExpose({ close })
</script>

<template>
  <UiModal
    :open="shown"
    :label="label"
    appear
    data-settings-controls
    class="max-h-[85dvh] w-[min(580px,100%)] overflow-hidden"
    @dismiss="close"
    @after-leave="emit('close')"
  >
    <header class="flex shrink-0 items-center gap-2 border-b border-line px-5 py-3">
      <div class="min-w-0 flex-1 wrap-anywhere">
        <slot name="header" />
      </div>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="close"
      />
    </header>
    <div class="min-h-0 overflow-y-auto overscroll-contain p-5 wrap-anywhere">
      <slot />
    </div>
    <footer
      v-if="footer && $slots.actions"
      class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3"
    >
      <slot name="actions" />
    </footer>
  </UiModal>
</template>
