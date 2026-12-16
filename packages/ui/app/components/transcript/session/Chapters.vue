<script setup lang="ts">
// The floating table of contents of a transcript: its chapters (MarkChapter); a click scrolls to the divider.
import type { Chapter } from '~/lib/session/links'

defineProps<{ chapters: Chapter[] }>()
const emit = defineEmits<{ jump: [id: string] }>()
const open = ref<boolean>(false)

function jump(id: string) {
  open.value = false
  emit('jump', id)
}
</script>

<template>
  <div class="absolute top-3 right-3 z-10 flex flex-col items-end gap-1">
    <UiIconButton
      icon="list"
      :label="tt('Chapters')"
      :size="28"
      :icon-size="14"
      :aria-expanded="open"
      @click="open = !open"
    />
    <nav
      v-if="open"
      :aria-label="tt('Chapters')"
      class="flex max-h-[60vh] w-64 flex-col overflow-y-auto border border-default bg-surface py-1"
    >
      <button
        v-for="c in chapters"
        :key="c.id"
        type="button"
        class="truncate px-3 py-1.5 text-left text-[12.5px] text-toned hover:bg-hover hover:text-strong"
        :title="c.summary || c.title"
        @click="jump(c.id)"
      >
        {{ c.title }}
      </button>
    </nav>
  </div>
</template>
