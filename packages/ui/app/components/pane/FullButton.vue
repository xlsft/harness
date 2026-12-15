<script setup lang="ts">
import type { PaneName } from '~/composables/usePanes'

defineProps<{ pane: PaneName, sessionId: string }>()
const { isFull, enter } = usePaneFullscreen()
</script>

<template>
  <UiIconButton
    v-if="!isFull(sessionId, pane)"
    :size="30"
    icon="full"
    :label="tt('Open full screen')"
    @click="enter(sessionId, pane)"
  />
</template>
