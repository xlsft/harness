<script setup lang="ts">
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
      class="flex h-12 shrink-0 items-center border-b border-line pr-2 pl-5"
    >
      <h1
        data-tauri-drag-region
        class="m-0 flex-1 text-[14px] font-semibold text-strong"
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
    <SettingsPage />
  </UiModal>
</template>
