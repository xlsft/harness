<script setup lang="ts">
defineProps<{ title?: string, error?: string, busy?: boolean, placeholder: string, limitLabel: string, disabled?: boolean }>()
const emit = defineEmits<{ add: [], close: [] }>()
const name = defineModel<string>('name', { required: true })
const maxSessions = defineModel<string>('maxSessions', { required: true })
</script>

<template>
  <SettingsAddDialog
    :title="title ?? tt('Add machine')"
    :error="error"
    :busy="busy"
    @close="emit('close')"
  >
    <p class="set-sub">
      <slot name="description" />
    </p>
    <div class="set-tile grid gap-3 p-4 text-xs text-strong">
      <label class="flex flex-col gap-1">
        {{ tt('Name') }}
        <UiInput
          v-model="name"
          size="regular"
          :placeholder="placeholder"
        />
      </label>
      <slot name="audience" />
      <label class="flex items-center justify-between gap-2">
        {{ limitLabel }}
        <UiInput
          v-model="maxSessions"
          type="number"
          min="1"
          size="regular"
          class="w-28 shrink-0 tabular-nums"
        />
      </label>
    </div>
    <slot name="config" />
    <template #footer>
      <UiButton
        variant="primary"
        size="md"
        :disabled="busy || disabled || !name.trim()"
        @click="emit('add')"
      >
        {{ tt('Add machine') }}
      </UiButton>
      <UiButton
        size="md"
        :disabled="busy"
        @click="emit('close')"
      >
        {{ tt('Cancel') }}
      </UiButton>
    </template>
  </SettingsAddDialog>
</template>
