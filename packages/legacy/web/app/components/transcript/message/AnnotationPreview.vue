<script setup lang="ts">
import type { Annotation } from '~/lib/session/annotations'

defineProps<{ note: Annotation }>()
</script>

<template>
  <div class="max-h-64 overflow-auto wrap-anywhere whitespace-pre-wrap text-xs leading-relaxed text-strong select-text">
    <p class="mb-1 text-muted">
      {{ tt('Selected text') }}
    </p>
    <p>{{ note.quote }}</p>
    <template v-if="note.comment">
      <p class="mt-3 mb-1 text-muted">
        {{ tt('User comment') }}
      </p>
      <p>{{ note.comment }}</p>
    </template>
  </div>
</template>
