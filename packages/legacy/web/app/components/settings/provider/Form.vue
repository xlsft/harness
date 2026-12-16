<script setup lang="ts">
const props = defineProps<{
  busy: boolean
  ready: boolean
  canShare: boolean
  action?: string
}>()
const emit = defineEmits<{ submit: [], cancel: [] }>()
const shared = defineModel<boolean>('shared', { required: true })

function submit() {
  if (!props.busy && props.ready) emit('submit')
}
</script>

<template>
  <form
    class="flex flex-col gap-3 border-t border-default px-5 py-4"
    @submit.prevent="submit"
  >
    <slot />
    <div class="flex flex-wrap items-center gap-3">
      <label
        v-if="canShare"
        class="flex items-center gap-2 text-[11.5px] text-muted"
      >
        <UiToggle
          v-model="shared"
          :label="tt('Share with everyone on this server')"
        />{{ tt('Share with everyone on this server') }}
      </label>
      <slot name="scope" />
      <span class="flex-1" />
      <UiButton
        size="md"
        variant="ghost"
        tone="muted"
        @click="emit('cancel')"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="busy || !ready"
      >
        {{ action ?? (busy ? tt('Connecting…') : tt('Connect')) }}
      </UiButton>
    </div>
  </form>
</template>
