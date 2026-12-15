<script setup lang="ts">
import type { PaneName } from '~/composables/usePanes'

defineProps<{ pane: PaneName, sessionId: string }>()
const { isFull, enter } = usePaneFullscreen()
</script>

<template>
  <PaneButton
    v-if="!isFull(sessionId, pane)"
    icon="full"
    :label="tt('Open full screen')"
    @click="enter(sessionId, pane)"
  />
</template>
