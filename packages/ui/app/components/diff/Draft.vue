<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'

defineProps<{ editing: boolean }>()
const emit = defineEmits<{ save: [], cancel: [] }>()
const text = defineModel<string>({ required: true })

const input = useTemplateRef<HTMLTextAreaElement>('input')

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('cancel')
  else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    emit('save')
  }
}

onMounted(() => input.value?.focus())
</script>

<template>
  <div class="sticky left-0 flex w-[100cqw] flex-col gap-1.5 border border-accent bg-raised px-3 py-2">
    <slot />
    <textarea
      ref="input"
      v-model="text"
      rows="3"
      :placeholder="tt('What should change here?')"
      :aria-label="tt('Comment')"
      data-draft
      class="w-full resize-y bg-transparent text-[12px] leading-[1.6] whitespace-pre-wrap text-strong outline-none placeholder:text-muted"
      @keydown="onKey"
    />
    <div class="flex items-center gap-2 text-[11.5px]">
      <span class="inline-flex items-center gap-1 text-muted"><UiKeys keys="meta+enter" />{{ tt('save') }}<UiKeys keys="escape" />{{ tt('cancel') }}</span>
      <span class="flex-1" />
      <UiButton @click="emit('cancel')">
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        variant="primary"
        :disabled="!text.trim() && !editing"
        @click="emit('save')"
      >
        {{ editing ? tt('Save') : tt('Comment') }}
      </UiButton>
    </div>
  </div>
</template>
