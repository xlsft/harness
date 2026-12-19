<script setup lang="ts">
// Parallel tool calls of one assistant message, as collapsed rows (the `.tool` box of Main.dc.html).
// A row expands into its full card; Ctrl+O (verbose) expands them all.
import type { ToolItem } from '~/lib/session/types'

defineProps<{ tools: ToolItem[], sessionId: string }>()
</script>

<template>
  <div class="overflow-hidden border border-default">
    <TranscriptToolRow
      v-for="(t, i) in tools"
      :key="t.id"
      :tool="t"
      :session-id="sessionId"
      :first="i === 0"
    />
  </div>
</template>
