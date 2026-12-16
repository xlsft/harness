<script setup lang="ts">
import type { Token } from '~/utils/highlight'

defineProps<{ lines: Token[][], running: boolean, trailingBreak?: boolean, command?: boolean }>()
</script>

<template>
  <pre
    class="m-0 max-h-80 overflow-auto bg-surface px-3 py-[9px] text-[12px] leading-[1.6]"
    :class="running ? 'text-muted' : 'text-toned'"
  ><span
    v-if="command"
    class="text-muted select-none"
  >$ </span><template
    v-for="(line, i) in lines"
    :key="i"
  ><span
    v-for="(token, j) in line"
    :key="j"
    :style="{ color: running && !command ? undefined : token.c }"
  >{{ token.t }}</span>{{ trailingBreak || i < lines.length - 1 ? '\n' : '' }}</template><slot /><span
    v-if="running"
    class="h-caret ml-0.5 bg-graphite-200"
  /></pre>
</template>
