<script setup lang="ts">
import type { PreviewServerVM } from '~/lib/browser/types'
import { usePreviewServers } from '~/composables/usePreviewServers'

const props = defineProps<{ sessionId: string }>()
const { shown, logsOf, errorsOnly, lines, failure, stops, toggleLogs, stop } = usePreviewServers(() => props.sessionId)
const output = ref<HTMLElement | null>(null)

// Follow the latest lines unless the reader scrolled up.
watch(lines, () => {
  const el = output.value
  if (!el || el.scrollHeight - el.scrollTop - el.clientHeight >= 8) return
  void nextTick(() => {
    if (el === output.value) el.scrollTo({ top: el.scrollHeight })
  })
})

const dot = (s: PreviewServerVM) => (s.status === 'running' ? 'bg-ok' : s.status === 'starting' ? 'bg-warn' : 'bg-bad')
const statusText = (s: PreviewServerVM) => (s.status === 'exited' ? `exited ${s.exitCode}` : s.status === 'starting' ? 'starting' : '')
</script>

<template>
  <div
    v-if="shown.length"
    :aria-label="tt('Dev servers')"
    class="shrink-0 border-b border-line bg-surface text-[12px] text-muted"
  >
    <div
      v-for="s in shown"
      :key="s.id"
      class="flex items-center gap-2 px-3 py-1"
      :title="s.commandLine"
    >
      <span
        aria-hidden="true"
        class="size-1.5 shrink-0"
        :class="dot(s)"
      />
      <span class="min-w-0 truncate text-strong">{{ s.name }}</span>
      <span class="shrink-0 tabular-nums">:{{ s.port }}</span>
      <span
        v-if="statusText(s)"
        class="shrink-0"
      >{{ statusText(s) }}</span>
      <span class="flex-1" />
      <span
        v-if="stops.get(s.id)?.error"
        role="alert"
        class="min-w-0 wrap-anywhere text-bad"
      >{{ stops.get(s.id)?.error }}</span>
      <UiButton
        :aria-pressed="logsOf === s.id"
        @click="toggleLogs(s.id)"
      >
        {{ tt('Logs') }}
      </UiButton>
      <UiButton
        v-if="s.status === 'running' || s.status === 'starting'"
        tone="danger"
        :disabled="stops.get(s.id)?.pending"
        @click="stop(s)"
      >
        {{ tt('Stop') }}
      </UiButton>
    </div>
    <div
      v-if="logsOf"
      class="border-t border-line"
    >
      <label class="flex items-center gap-1.5 px-3 py-1">
        <input
          v-model="errorsOnly"
          type="checkbox"
        >
        {{ tt('Errors only') }}
      </label>
      <p
        v-if="failure"
        role="alert"
        class="m-0 px-3 pb-1 text-bad"
      >
        {{ failure }}
      </p>
      <pre
        ref="output"
        class="m-0 max-h-[200px] overflow-auto px-3 pb-2 font-mono text-[11.5px] leading-[1.45] whitespace-pre-wrap text-strong"
      >{{ lines.length ? lines.join('\n') : 'No output.' }}</pre>
    </div>
  </div>
</template>
