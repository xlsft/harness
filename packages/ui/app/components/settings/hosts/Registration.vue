<script setup lang="ts">
defineProps<{ placeholder: string, limitLabel: string, disabled?: boolean }>()
const emit = defineEmits<{ add: [], close: [] }>()
const name = defineModel<string>('name', { required: true })
const maxSessions = defineModel<string>('maxSessions', { required: true })
</script>

<template>
  <div class="flex flex-col gap-2">
    <label class="flex flex-col gap-1 text-muted">
      {{ tt('Name') }}
      <UiInput
        v-model="name"
        size="regular"
        :placeholder="placeholder"
      />
    </label>
    <slot name="audience" />
    <label class="flex items-center gap-1.5 text-muted">
      {{ limitLabel }}
      <UiInput
        v-model="maxSessions"
        type="number"
        min="1"
        size="regular"
        class="w-16"
      />
    </label>
    <slot name="config" />
    <div class="flex gap-2">
      <UiButton
        variant="primary"
        size="sm"
        :disabled="disabled || !name.trim()"
        @click="emit('add')"
      >
        {{ tt('Add machine') }}
      </UiButton>
      <UiButton
        size="sm"
        @click="emit('close')"
      >
        {{ tt('Close') }}
      </UiButton>
    </div>
  </div>
</template>
