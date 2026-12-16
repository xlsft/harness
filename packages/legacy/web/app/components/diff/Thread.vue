<script setup lang="ts">
import type { DiffComment, ThreadEntry } from '~/lib/review'

defineProps<{ comment: DiffComment, entries?: ThreadEntry[] }>()
const emit = defineEmits<{ edit: [], remove: [], reply: [] }>()
const text = defineModel<string>()

function onReplyKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  emit('reply')
}
</script>

<template>
  <div class="sticky left-0 flex w-[100cqw] flex-col gap-1.5 border-y border-l-2 border-default border-l-accent bg-raised px-3 py-1.5 whitespace-pre-wrap text-toned">
    <template v-if="entries">
      <template
        v-for="(entry, index) in entries"
        :key="index"
      >
        <div class="flex items-start gap-2">
          <span class="w-10 shrink-0 text-[11px] text-muted">{{ tt('you') }}</span>
          <span class="min-w-0 flex-1 text-strong select-text">{{ entry.text }}</span>
        </div>
        <div class="flex items-start gap-2">
          <span class="w-10 shrink-0 text-[11px] text-accent">{{ tt('agent') }}</span>
          <span
            v-if="entry.reply?.text"
            class="max-h-60 min-w-0 flex-1 overflow-y-auto select-text"
          >{{ entry.reply.text }}</span>
          <span
            v-else
            class="inline-flex items-center gap-1.5 text-muted"
          ><UiIcon
            name="loading"
            :size="12"
            spin
          />{{ entry.reply ? 'working' : 'queued' }}</span>
        </div>
      </template>
      <div class="ml-12">
        <UiTextarea
          v-model="text"
          variant="plain"
          size="sm"
          rows="1"
          :placeholder="tt('Reply…')"
          :aria-label="tt('Reply')"
          @keydown="onReplyKey"
        />
      </div>
    </template>
    <div
      v-else
      class="flex items-start gap-2"
    >
      <span class="min-w-0 flex-1 select-text">{{ comment.text }}</span>
      <span
        v-if="comment.sent"
        class="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted"
      ><UiIcon
        name="check"
        :size="11"
      />{{ tt('sent') }}</span>
      <template v-else>
        <UiButton
          variant="ghost"
          tone="muted"
          @click="emit('edit')"
        >
          {{ tt('Edit') }}
        </UiButton>
        <UiButton
          variant="ghost"
          tone="danger"
          @click="emit('remove')"
        >
          {{ tt('Delete') }}
        </UiButton>
      </template>
    </div>
  </div>
</template>
