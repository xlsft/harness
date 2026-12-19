<script setup lang="ts">
import { useRecoveryStore } from '~/stores/recovery.store'

const recovery = useRecoveryStore()
</script>

<template>
  <UiModal
    v-if="recovery.active"
    open
    appear
    data-settings-controls
    :label="recovery.active.title"
    class="max-h-full w-[min(460px,100%)] overflow-hidden bg-default"
    @dismiss="recovery.cancel"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ recovery.active.title }}
      </h2>
    </header>
    <div class="dialog-body flex flex-col gap-3 break-words text-xs">
      <p
        role="alert"
        class="text-bad"
      >
        {{ recovery.failure || recovery.active.reason }}
      </p>
      <p class="whitespace-pre-line text-toned">
        {{ recovery.active.explanation }}
      </p>
      <UiSelect
        v-if="recovery.active.options"
        v-model="recovery.choice"
        :options="recovery.active.options"
        :disabled="recovery.pending"
        :aria-label="tt('Choose an action')"
        :placeholder="tt('Choose an action')"
      />
    </div>
    <div class="dialog-actions">
      <UiButton
        size="md"
        :disabled="recovery.pending"
        @click="recovery.cancel"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        :tone="recovery.active.destructive ? 'danger' : undefined"
        :disabled="recovery.pending || !recovery.ready"
        @click="recovery.confirm"
      >
        {{ tt('Confirm') }}
      </UiButton>
    </div>
  </UiModal>
</template>
