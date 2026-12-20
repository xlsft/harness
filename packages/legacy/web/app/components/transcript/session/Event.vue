<script setup lang="ts">
// Chat events and notices (Event.dc.html): hook output, provider error with retry, context compaction,
// interruption, turn usage footer, and plain info / warning notices.
import { resolveInputTokens } from '~/utils/format'
import type { CompactItem, HookItem, NoticeItem, TurnItem } from '~/lib/session/types'

const props = defineProps<{
  notice?: NoticeItem
  retrying?: boolean
  version?: { index: number, count: number }
  readOnly?: boolean
  hook?: HookItem
  compact?: CompactItem
  turn?: TurnItem
  // Server chats have an answer but no desktop turn accounting.
  answer?: boolean
  forkDisabled?: boolean
  // The turn footer's Read aloud is on (this turn's answer is being spoken).
  speaking?: boolean
  // Its audio is being made (before any sound).
  speechLoading?: boolean
  readHint?: string
  // The session's engine cannot fork.
  noFork?: boolean
}>()
const summaryOpen = ref(false)
const emit = defineEmits<{ select: [index: number], retry: [], switchModel: [], copy: [], fork: [], readAloud: [], react: [emoji: string] }>()

// What the row says after the command: the hook's own words, else how it ended.
const hookResult = computed(() => {
  const h = props.hook
  if (!h) return ''
  if (h.output) return h.output
  switch (h.state) {
    case 'running': return h.async ? 'running on its own' : 'running'
    case 'blocked': return 'blocked'
    case 'error': return 'failed'
    case 'timed_out': return 'timed out'
    case 'canceled': return 'canceled'
  }
  return h.decision
})
const hookTone = computed(() => {
  switch (props.hook?.state) {
    case 'ok': return 'text-ok'
    case 'running': case 'canceled': return 'text-muted'
    case 'blocked': return 'text-warn'
  }
  return 'text-bad'
})

// Provider errors: "title|detail" (the detail line is optional).
const error = computed(() => {
  if (!props.notice || props.notice.level !== 'error') return null
  const [title, detail] = props.notice.text.split('|')
  return { title: title ?? '', detail: detail ?? '' }
})

const store = useSessionStore()
const usageLine = computed(() => {
  const t = props.turn
  if (!t) return ''
  const input = resolveInputTokens(t.usage.inputTokens, t.usage.cacheReadTokens, t.usage.cacheCreationTokens)
  if (props.answer) {
    if (!input && !t.usage.outputTokens) return ''
    return tt('{0} in · {1} out', [formatTokens(input), formatTokens(t.usage.outputTokens)])
  }
  const model = store.models.find(m => m.id === t.model)?.displayName || t.model
  return [model, `${formatTokens(input)} in`, `${formatTokens(t.usage.outputTokens)} out`, formatCost(t.costUsd), formatDuration(t.durationMs)].filter(Boolean).join(' · ')
})
</script>

<template>
  <!-- hook output -->
  <div
    v-if="hook"
    class="flex flex-wrap items-center gap-[9px] border border-dashed border-default px-3 py-1.5 text-[12px] text-muted"
  >
    <UiIcon
      name="hook"
      :size="14"
      class="text-warn"
    />
    {{ hook.event }}<template v-if="hook.toolName">
      ({{ hook.toolName }})
    </template>
    <span
      class="max-w-full truncate text-toned select-text"
      :title="`${hook.command} (${hook.source} settings)`"
    >{{ hook.command }}</span>
    <span
      class="min-w-0 break-words whitespace-pre-wrap select-text"
      :class="hookTone"
    >{{ hookResult }}</span>
    <span class="flex-1" />{{ hook.durationMs ? formatSeconds(hook.durationMs) : '' }}
  </div>

  <!-- provider error with retry -->
  <div
    v-else-if="error"
    class="flex flex-col gap-2 border border-l-2 border-default border-l-bad px-3 py-[9px] text-[12.5px]"
  >
    <span class="flex items-center gap-[9px]"><UiIcon
      name="warn"
      class="text-bad"
    /><span class="text-strong select-text">{{ error.title }}</span></span>
    <span
      v-if="error.detail"
      class="text-[12px] text-muted select-text"
    >{{ error.detail }}</span>
    <div
      v-if="!readOnly"
      class="flex gap-2"
    >
      <UiButton
        size="sm"
        :disabled="retrying"
        @click="emit('retry')"
      >
        {{ tt('Retry now') }}
      </UiButton>
      <UiButton
        size="sm"
        @click="emit('switchModel')"
      >
        {{ tt('Switch model') }}
      </UiButton>
    </div>
  </div>

  <!-- a message or report from another session: never the user's word -->
  <div
    v-else-if="notice?.session"
    class="flex flex-col gap-1.5 text-[12px] text-muted"
    data-session-note
  >
    <span class="whitespace-pre-wrap select-text">{{ notice.text }}</span>
    <TranscriptSessionRow
      :id="notice.session.id"
      :name="notice.session.name"
      :title="notice.session.title"
    />
  </div>

  <!-- info / warning notice -->
  <div
    v-else-if="notice"
    class="flex items-center gap-2 text-[12px] select-text"
    :class="notice.level === 'warning' ? 'text-warn' : 'text-muted'"
  >
    <UiIcon
      :name="notice.level === 'warning' ? 'alert' : 'info'"
      :size="14"
    />{{ notice.text }}
  </div>

  <!-- compaction, with the summary the conversation continues from -->
  <div
    v-else-if="compact"
    class="flex flex-col gap-2"
  >
    <div class="flex items-center gap-3 text-[11.5px] text-muted">
      <span class="h-px flex-1 bg-line" />
      {{ tt('Context compacted{0} · {1} → {2} tokens', [compact.trigger === 'idle' ? tt(' while idle') : '', formatTokens(compact.tokensBefore), formatTokens(compact.tokensAfter)]) }}
      <button
        v-if="compact.summary"
        type="button"
        class="link"
        :aria-expanded="summaryOpen"
        @click="summaryOpen = !summaryOpen"
      >
        {{ summaryOpen ? 'hide summary' : 'summary' }}
      </button>
      <span class="h-px flex-1 bg-line" />
    </div>
    <div
      v-if="summaryOpen && compact.summary"
      class="max-h-80 overflow-y-auto border border-default bg-surface px-4 py-3 text-[13px]"
    >
      <MarkdownBlock
        chat
        :text="compact.summary"
      />
    </div>
  </div>

  <!-- interrupted turn -->
  <!-- interrupted turn: the model answers the Stop itself, in a message of its own -->
  <template v-else-if="turn && turn.result === 'interrupted'" />

  <!-- turn usage footer -->
  <div
    v-else-if="turn || answer"
    class="flex flex-wrap items-center gap-1 text-[11px] text-muted"
  >
    <UiIconButton
      icon="clipboard"
      :label="tt('Copy')"
      :size="26"
      :icon-size="14"
      @click="emit('copy')"
    />
    <UiIconButton
      icon="retry"
      :disabled="retrying"
      :label="tt('Retry')"
      :size="26"
      :icon-size="14"
      @click="emit('retry')"
    />
    <template v-if="version">
      <UiIconButton
        icon="arrow-left"
        :label="tt('Previous version')"
        :size="26"
        :icon-size="14"
        :disabled="!version.index"
        @click="emit('select', version.index - 1)"
      />
      <span class="tabular-nums">{{ version.index + 1 }}/{{ version.count }}</span>
      <UiIconButton
        icon="arrow-right"
        :label="tt('Next version')"
        :size="26"
        :icon-size="14"
        :disabled="version.index === version.count - 1"
        @click="emit('select', version.index + 1)"
      />
    </template>
    <UiIconButton
      v-if="!noFork"
      :disabled="forkDisabled"
      icon="branch"
      :label="tt('Fork from here')"
      :size="26"
      :icon-size="14"
      @click="emit('fork')"
    />
    <span :title="readHint">
      <UiIconButton
        :icon="speechLoading ? 'loading' : speaking ? 'stop' : 'speaker'"
        :label="speaking ? tt('Stop reading') : tt('Read aloud')"
        :size="26"
        :icon-size="14"
        :class="speaking && 'text-accent!'"
        :spin="speechLoading"
        :disabled="!!readHint"
        :tooltip="readHint"
        @click="emit('readAloud')"
      />
    </span>
    <AccountReaction
      v-if="turn && !readOnly"
      variant="message"
      :selected="turn.reaction"
      @react="emit('react', $event)"
    />
    <span class="flex-1" />
    <span
      v-if="turn && (turn.result === 'error' || turn.result === 'max_turns')"
      class="text-bad select-text"
    >{{ turn.errorMessage || 'turn failed' }} ·</span>
    {{ usageLine }}
  </div>
</template>
