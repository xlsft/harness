<script setup lang="ts">
defineProps<{ title: string, back?: boolean, error?: string, busy?: boolean, closeLabel?: string }>()
const emit = defineEmits<{ close: [], back: [] }>()
</script>

<template>
  <UiModal
    open
    appear
    :label="title"
    data-settings-controls
    class="max-h-[min(632px,85dvh)] w-[min(540px,100%)] overflow-hidden bg-default"
    @dismiss="!busy && emit('close')"
  >
    <div class="dialog-head">
      <UiIconButton
        v-if="back"
        icon="arrow-left"
        :label="tt('Back')"
        :disabled="busy"
        @click="emit('back')"
      />
      <h2 class="dialog-title">
        {{ title }}
      </h2>
      <UiIconButton
        icon="close"
        :disabled="busy"
        :label="closeLabel ?? tt('Close')"
        @click="emit('close')"
      />
    </div>
    <div class="dialog-body">
      <UiNotice
        v-if="error"
        variant="error"
        appearance="outline"
        class="mb-3"
      >
        {{ error }}
      </UiNotice>
      <slot />
    </div>
    <div
      v-if="$slots.footer"
      class="dialog-actions"
    >
      <slot name="footer" />
    </div>
  </UiModal>
</template>
