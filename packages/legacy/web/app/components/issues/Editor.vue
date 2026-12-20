<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'

const props = defineProps<{
  save: () => Promise<void>
  remove?: () => Promise<void>
  target?: string
  submitLabel?: string
  dialog?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const error = defineModel<string>('error')

const { submit, run, pending, error: failure } = useFormSubmission(() => props.save())
async function confirmRemoval() {
  if (pending.value || !props.remove) return false
  await run(props.remove)
  // Surface refusals in the editor and expire the submitted confirmation.
  return true
}

// Load and validation failures share the notice and keep their own clearing rules.
watch(failure, (message) => {
  if (message !== undefined) error.value = message
})
</script>

<template>
  <form
    class="flex min-h-0 flex-col"
    :class="dialog ? 'overflow-hidden' : 'gap-2.5 border border-line p-3.5'"
    @submit.prevent="submit"
  >
    <div :class="dialog ? 'dialog-body flex flex-col gap-5' : 'contents'">
      <UiNotice
        v-if="error"
        variant="error"
        appearance="plain"
      >
        {{ error }}
      </UiNotice>
      <slot />
    </div>
    <div :class="dialog ? 'dialog-actions' : 'flex items-center gap-2'">
      <UiButton
        v-if="dialog"
        size="md"
        :disabled="pending"
        @click="emit('close')"
      >
        {{ tt('Cancel') }}
      </UiButton>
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
        v-if="!dialog"
        size="md"
        variant="ghost"
        @click="emit('close')"
      >
        {{ tt('Close') }}
      </UiButton>
      <slot
        v-if="!dialog"
        name="status"
      />
      <SettingsProviderRemove
        v-if="remove && target"
        :target="target"
        :action="tt('Delete')"
        :warning="tt('Delete with all its issues')"
        :disabled="pending"
        :remove="confirmRemoval"
      />
    </div>
  </form>
</template>
