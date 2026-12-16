<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'

const props = defineProps<{
  save: () => Promise<void>
  remove?: () => Promise<void>
  submitLabel?: string
}>()
const emit = defineEmits<{ close: [] }>()
const error = defineModel<string>('error')

const { submit, run, pending, error: failure } = useFormSubmission(() => props.save())
const confirming = ref<boolean>(false)

function confirmRemoval() {
  if (pending.value || !props.remove) return
  if (!confirming.value) {
    confirming.value = true
    return
  }
  return run(props.remove)
}

// Load and validation failures share the notice and keep their own clearing rules.
watch(failure, (message) => {
  if (message !== undefined) error.value = message
})
</script>

<template>
  <form
    class="flex flex-col gap-2.5 border border-line p-3.5"
    @submit.prevent="submit"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="plain"
    >
      {{ error }}
    </UiNotice>
    <slot />
    <div class="flex items-center gap-2">
      <slot name="leading" />
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="pending"
      >
        {{ submitLabel ?? tt('Save') }}
      </UiButton>
      <UiButton
        size="md"
        variant="ghost"
        @click="emit('close')"
      >
        {{ tt('Close') }}
      </UiButton>
      <slot name="status" />
      <UiButton
        v-if="remove"
        size="md"
        tone="danger"
        :disabled="pending"
        @click="confirmRemoval"
      >
        {{ confirming ? tt('Delete with all its issues') : tt('Delete') }}
      </UiButton>
    </div>
  </form>
</template>
