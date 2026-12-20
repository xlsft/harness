<script setup lang="ts">
import { SplitterResizeHandle } from 'reka-ui'

defineProps<{ dir: 'row' | 'col' }>()

// Reka re-registers the handle if the margins change identity, losing the active drag before mouseup.
const SPLIT_HIT_MARGINS = { coarse: 12, fine: 4 }
</script>

<template>
  <SplitterResizeHandle
    :hit-area-margins="SPLIT_HIT_MARGINS"
    class="relative z-10 shrink-0 bg-(--ui-divider) transition-colors hover:bg-primary data-[state=drag]:bg-primary"
    :class="dir === 'row' ? 'w-px' : 'h-px'"
  />
</template>
