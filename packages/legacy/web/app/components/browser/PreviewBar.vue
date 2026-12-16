<script setup lang="ts">
import { PreviewServer_Status, type PreviewServer } from '~/gen/harness/agent/v1/preview_pb'
import { usePreviewServers } from '~/composables/browser/usePreviewServers'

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

const dot = (s: PreviewServer) => (s.status === PreviewServer_Status.RUNNING ? 'bg-ok' : s.status === PreviewServer_Status.STARTING ? 'bg-warn' : 'bg-bad')
const statusText = (s: PreviewServer) => (s.status === PreviewServer_Status.EXITED ? `exited ${s.exitCode}` : s.status === PreviewServer_Status.STARTING ? 'starting' : '')
</script>

<template>
  <div
    v-if="shown.length"
    :aria-label="tt('Dev servers')"
    class="shrink-0 border-b border-line bg-surface text-[12px] text-muted"
  >
    <div
      v-for="s in shown"
      :key="s.serverId"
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
      <UiNotice
        v-if="stops.get(s.serverId)?.error"
        variant="error"
        appearance="plain"
      >
        {{ stops.get(s.serverId)?.error }}
      </UiNotice>
      <UiButton
        :aria-pressed="logsOf === s.serverId"
        @click="toggleLogs(s.serverId)"
      >
        {{ tt('Logs') }}
      </UiButton>
      <UiButton
        v-if="s.status === PreviewServer_Status.RUNNING || s.status === PreviewServer_Status.STARTING"
        tone="danger"
        :disabled="stops.get(s.serverId)?.pending"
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
      <UiNotice
        v-if="failure"
        variant="error"
        appearance="plain"
        class="px-3 pb-1"
      >
        {{ failure }}
      </UiNotice>
      <pre
        ref="output"
        class="m-0 max-h-[200px] overflow-auto px-3 pb-2 font-mono text-[11.5px] leading-[1.45] whitespace-pre-wrap text-strong"
      >{{ lines.length ? lines.join('\n') : 'No output.' }}</pre>
    </div>
  </div>
</template>
