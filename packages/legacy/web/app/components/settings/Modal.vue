<script setup lang="ts">
defineProps<{ serverOnly?: boolean }>()
const modal = useSettingsModal()
</script>

<template>
  <UiModal
    :open="modal.isOpen.value"
    :label="tt('Settings')"
    placement="window"
    class="h-[min(680px,100%)] w-[min(920px,100%)] overflow-hidden bg-default"
    @dismiss="modal.close()"
  >
    <template #backdrop>
      <div
        data-tauri-drag-region
        class="absolute inset-x-0 top-0 h-[52px]"
      />
    </template>
    <div
      data-tauri-drag-region
      class="dialog-head"
    >
      <h1
        data-tauri-drag-region
        class="dialog-title"
      >
        {{ tt('Settings') }}
      </h1>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        kbd="esc"
        @click="modal.close()"
      />
    </div>
    <SettingsPage :server-only="serverOnly" />
  </UiModal>
</template>
