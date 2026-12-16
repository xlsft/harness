<script setup lang="ts">
import '@xterm/xterm/css/xterm.css'
import { useTerminalScreen, type TerminalEvents } from '~/composables/terminal/useTerminalScreen'
import type { CursorStyle } from '~/lib/terminal/screen'

const props = withDefaults(defineProps<{ cursorStyle?: CursorStyle, cursorBlink?: boolean }>(), { cursorStyle: 'block', cursorBlink: true })
const emit = defineEmits<TerminalEvents>()

const host = ref<HTMLElement | null>(null)
const { theme, screen } = useTerminalScreen(host, props, emit)

defineExpose(screen)
</script>

<template>
  <div
    ref="host"
    data-xterm-host
    class="size-full min-h-0 min-w-0 overflow-hidden p-2"
    :style="{ background: theme.tokens.surface }"
  />
</template>

<style scoped>
[data-xterm-host] :deep(.xterm) {
  height: 100%;
}
[data-xterm-host] :deep(.xterm-viewport) {
  background: transparent !important;
}
</style>
