<script setup lang="ts">
defineProps<{
  title: string
  name: string
  warning: string
  action: string
  busy: boolean
  disabled?: boolean
  error?: string
}>()
const emit = defineEmits<{ cancel: [], confirm: [] }>()
const confirmation = defineModel<string>()
</script>

<template>
  <SettingsAddDialog
    :title="title"
    :busy="busy"
    :error="error"
    @close="emit('cancel')"
  >
    <div class="flex flex-col gap-3">
      <slot />
      <UiNotice
        variant="error"
        appearance="outline"
      >
        {{ warning }}
      </UiNotice>
      <label class="dialog-field wrap-anywhere">
        {{ tt('Type {0} to confirm.', [name]) }}
        <UiInput
          v-model="confirmation"
          :aria-label="tt('Confirm name')"
          :disabled="busy"
          size="regular"
          autocomplete="off"
        />
      </label>
    </div>
    <template #footer>
      <UiButton
        size="md"
        :disabled="busy"
        @click="emit('cancel')"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        tone="danger"
        :disabled="busy || disabled || !name || confirmation !== name"
        @click="emit('confirm')"
      >
        {{ action }}
      </UiButton>
    </template>
  </SettingsAddDialog>
</template>
