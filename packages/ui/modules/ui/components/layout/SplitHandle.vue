<script setup lang="ts">
import { SplitterResizeHandle } from 'reka-ui'

defineProps<{ dir: 'row' | 'col' }>()
</script>

<template>
  <SplitterResizeHandle
    :hit-area-margins="{ coarse: 12, fine: 4 }"
    class="relative z-10 shrink-0 bg-(--ui-divider) transition-colors hover:bg-primary data-[state=drag]:bg-primary"
    :class="dir === 'row' ? 'w-px' : 'h-px'"
  />
</template>
