<script setup lang="ts">
import type { Annotation } from '~/lib/session/annotations'
import AnnotationPreview from '~/components/transcript/message/AnnotationPreview.vue'

defineProps<{ notes: Annotation[], queued?: boolean }>()
</script>

<template>
  <span class="flex min-w-0 flex-wrap gap-2">
    <UPopover
      v-for="(note, index) in notes"
      :key="index"
      mode="hover"
      enable-touch
      :open-delay="150"
      :close-delay="150"
      :content="{ side: 'bottom', align: 'start', sideOffset: 6, collisionPadding: 12 }"
      :ui="{ content: 'max-w-80 rounded-box! border border-line bg-raised p-3 shadow-lg' }"
    >
      <span
        :tabindex="queued ? undefined : 0"
        class="min-w-0 max-w-64 cursor-help rounded-control border border-line bg-raised px-3 py-[5px] hover:border-accented focus-visible:outline-accent"
      >
        <UiAnnotationCard
          v-bind="note"
          :index="index"
          :multiple="notes.length > 1"
        />
      </span>
      <template #content>
        <AnnotationPreview :note="note" />
      </template>
    </UPopover>
  </span>
</template>
