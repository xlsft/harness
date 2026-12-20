<script setup lang="ts">
import { watch } from 'vue'

const props = defineProps<{ target: string, disabled?: boolean, label?: string, icon?: boolean, external?: boolean, action: string, warning: string, remove: () => Promise<boolean> }>()
const open = defineModel<boolean>('open', { default: false })
const pending = ref(false)
const confirmation = ref<string>()
watch(() => props.target, () => {
  confirmation.value = undefined
})
function cancel() {
  if (pending.value) return
  confirmation.value = undefined
  open.value = false
}
async function confirmRemoval() {
  if (props.disabled || !props.target || pending.value || confirmation.value !== props.target) return
  pending.value = true
  let removed = false
  try {
    removed = await props.remove()
  } finally {
    pending.value = false
  }
  if (removed) cancel()
}
</script>

<template>
  <UiIconButton
    v-if="icon"
    icon="trash"
    :label="action"
    :disabled="disabled || pending"
    :size="30"
    class="hover:text-bad!"
    @click="open = true"
  />
  <UiButton
    v-else-if="!external"
    :aria-label="label"
    :disabled="disabled || pending"
    variant="ghost"
    size="md"
    tone="danger"
    @click="open = true"
  >
    {{ action }}
  </UiButton>
  <UiModal
    v-if="open"
    open
    appear
    :label="action"
    data-settings-controls
    class="max-h-full w-[min(420px,100%)] overflow-hidden bg-default"
    @dismiss="cancel"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ action }} · {{ target }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        :disabled="pending"
        @click="cancel"
      />
    </header>
    <div class="dialog-body flex flex-col gap-3">
      <p
        role="alert"
        class="text-xs text-bad"
      >
        {{ warning }}
      </p>
      <label class="flex flex-col gap-2 break-words text-xs text-toned">
        {{ tt('Type {0} to confirm.', [target]) }}
        <UiInput
          v-model="confirmation"
          :aria-label="tt('Confirm name')"
          size="regular"
          autocomplete="off"
          :disabled="pending"
        />
      </label>
    </div>
    <div class="dialog-actions">
      <UiButton
        size="md"
        :disabled="pending"
        @click="cancel"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        tone="danger"
        :disabled="disabled || !target || pending || confirmation !== target"
        @click="confirmRemoval"
      >
        {{ tt('Confirm') }}
      </UiButton>
    </div>
  </UiModal>
</template>
