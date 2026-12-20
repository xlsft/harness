<script setup lang="ts">
// Transcript (Main.dc.html): bottom-anchored column (column-reverse keeps it pinned to the newest item),
// 790px max, 15px between items. Parallel tool calls of one message collapse into a ToolGroup.
import { useReaction } from '~/composables/account/useReaction'
import type { TranscriptView } from '~/stores/styles.store'
import { resolveSlashCommand } from '~/lib/session/slashCommands'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { isBusyStatus } from '~/lib/session/turnState'
import { useMessageMenu } from '~/composables/transcript/useMessageMenu'
import { useTranscriptActions } from '~/composables/transcript/useTranscriptActions'
import type { SessionState, UserItem } from '~/lib/session/types'
import { hasActions, isWaiting, pendingMessages } from '~/lib/session/delivery'
import { linkedSessionIds, SESSION_CARD_TOOLS } from '~/lib/session/links'
import { useTranscriptViewport } from '~/composables/transcript/useTranscriptViewport'

const props = defineProps<{ session: SessionState, view?: TranscriptView, preview?: boolean, source?: 'chat' | 'relay', pendingRequest?: string }>()
const store = useSessionStore()
// Markdown images of the transcript read local files through this session (ProseImg).
provide('md-session-id', computed(() => props.session.meta.id))

// Messages not read by the agent yet: handed to the client (sending, sent), in the client's queue, then in this
// browser's queue (lib/session/delivery.ts).
const queued = computed(() => props.preview || props.source === 'relay' ? [] : pendingMessages(props.session, props.source ? [] : store.outbox[props.session.meta.id]).filter(item => !turns?.isRetry(item.id)))
// A single folder such as /tmp is syntactically a command. Consult the
// session catalog only for transcripts with a possible command.
const commandCandidate = computed<string>(() => {
  for (const item of props.session.items) {
    if (item.kind !== 'user') continue
    const token = resolveSlashCommand(item.text.trimStart())
    if (token) return token
  }
  for (const item of queued.value) {
    const token = resolveSlashCommand(item.text.trimStart())
    if (token) return token
  }
  return ''
})
const menu = useSlashMenu(() => props.preview || props.source ? null : { sessionId: props.session.meta.id }, () => commandCandidate.value)
const commands = computed(() => new Set(menu.value.map(option => option.label)))
const waiting = computed(() => queued.value.filter(q => isWaiting(q.delivery)).length)
const working = computed(() => props.session.meta.status === 'working')
const now = useNow()
const activity = computed(() => {
  const s = props.session
  const todo = s.todos.find(t => t.status === 'in_progress')
  if (todo?.activeForm) return todo.activeForm
  // A running tool call says what it does in its own row just above.
  if (s.items.some(i => i.kind === 'tool' && i.status === 'running' && i.name !== 'Task')) return ''
  const last = s.items[s.items.length - 1]
  if (last?.kind === 'assistant' && last.streaming) return last.blocks[last.blocks.length - 1]?.type === 'thinking' ? 'Thinking' : 'Writing'
  return 'Thinking'
})
const busy = computed(() => isBusyStatus(props.session.meta.status))
// Another machine's session not driven from here offers Copy only.
const readOnly = computed(() => props.source === 'relay' || (props.session.meta.remote && !(store.remoteControl[props.session.meta.id] && props.session.meta.remoteControllable)))
// The last user message keeps its actions row visible; the others show it on hover.
const lastUser = computed(() => {
  const q = queued.value[queued.value.length - 1]
  if (q) return 'p:' + q.id
  const u = props.session.items.findLast(i => i.kind === 'user' && hasActions(i))
  return u ? 'u:' + u.id : ''
})

const transcript = props.preview ? undefined : useTranscriptActions(() => props.session, props.source)
const { messages, turns, speaking, speechLoading } = transcript ?? {}
const { current } = useReaction()

function react(event: MouseEvent, id: string) {
  if (event.type === 'mousedown' && event.detail !== 2) return
  if (readOnly.value || !turns || event.defaultPrevented || event.button !== 0) return
  if (!(event.target instanceof Element) || event.target.closest('a, button, input, textarea, select, pre, code, summary, [contenteditable], [role="button"]')) return
  const items = props.session.items
  const start = items.findIndex(item => item.kind === 'assistant' && item.id === id)
  if (start < 0) return
  for (let i = start + 1; i < items.length; i++) {
    const item = items[i]!
    if (item.kind === 'user') return
    if (item.kind !== 'turn') continue
    if (item.result === 'interrupted' || item.reaction) return
    // Word selection starts on the second press, before dblclick fires.
    if (event.type === 'mousedown') return event.preventDefault()
    return turns.react(item.id, current.value)
  }
}

const picker = usePickerRequest()
const { pending: retrying, run: submitRetry } = useSubmissionLock()
const context = transcript && !props.source ? useMessageMenu(() => props.session, transcript, () => readOnly.value, submitRetry) : undefined
const canTryAgain = computed(() => {
  const { meta, items } = props.session
  if (readOnly.value || queued.value.length || (meta.status !== 'error' && meta.status !== 'idle')) return false
  const last = items.findLast(item => item.kind === 'turn' || item.kind === 'user' || item.kind === 'assistant')
  return last?.kind === 'turn' && (last.result === 'error' || last.result === 'max_turns')
})

// The agent opens a page: the Browser pane shows it.
const { openPane } = usePanes()
watch(() => props.session.browserAction, (a) => {
  if (!props.source && a?.phase === 'started' && a.kind === 'navigate') openPane('browser')
})
// A session started from this one: the session list catches up.
const linkedKey = computed(() => linkedSessionIds(props.session.items).filter(store.isSessionMissing).join())
watch(linkedKey, (k) => {
  if (!props.source && k) void store.refreshList().catch(() => {})
})
// The box of the last turn (WrapUp), once the turn is over and until the user moves on.
const dismissedBoxes = useState<Record<string, boolean>>('next-step-dismissed', () => ({}))
const nextStep = computed(() => {
  if (canTryAgain.value || props.session.meta.status !== 'idle') return null
  const items = props.session.items
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!
    if (it.kind === 'user') return null
    if (it.kind === 'tool' && it.name === 'WrapUp' && it.status === 'ok') return dismissedBoxes.value[it.id] ? null : it
  }
  return null
})
const { scroller, content, scrolledUp, blocks, pinnedPlan, chapters, jump, onScroll, toBottom } = useTranscriptViewport(
  () => props.session, () => queued.value.length, () => props.view ?? 'normal',
  () => turns?.displayed.value.items ?? props.session.items
)
</script>

<template>
  <div class="relative flex min-h-0 flex-col">
    <AppContext
      :key="`menu-${session.meta.id}`"
      :session="source || preview ? undefined : session.meta"
      :bottom="toBottom"
      :root="scroller"
    />
    <TranscriptMessageSelection
      v-if="!preview"
      :key="session.meta.id"
      :root="scroller"
      :session="session.meta.id"
      :side-chat="!source && !session.meta.unsupported.includes('side_chat')"
    />
    <div
      ref="scroller"
      role="log"
      aria-live="off"
      :aria-label="tt('Conversation')"
      :aria-busy="session.meta.status !== 'idle'"
      class="flex min-h-0 flex-col-reverse px-5"
      :class="preview ? 'py-4' : 'flex-1 overflow-y-auto overscroll-y-none pt-[21px] pb-[144px]'"
      @scroll="onScroll"
    >
      <template v-if="!preview">
        <ImageViewer :session="session" />
      </template>
      <!-- The history is being replayed (first open): shown at once when it is in -->
      <div
        v-if="session.loading"
        class="m-auto"
        role="status"
        :aria-label="tt('Loading the session')"
      >
        <UiMark :width="28" />
      </div>
      <div
        v-else
        ref="content"
        data-transcript-body
        class="mx-auto flex w-full max-w-[790px] shrink-0 flex-col gap-[15px]"
      >
        <template
          v-for="b in blocks"
          :key="b.key"
        >
          <TranscriptToolCluster
            v-if="b.kind === 'cluster'"
            :entries="b.entries"
            :session-id="session.meta.id"
          />
          <TranscriptToolGroup
            v-else-if="b.kind === 'group'"
            :tools="b.tools"
            :session-id="session.meta.id"
          />
          <TranscriptOutputVisual
            v-else-if="b.kind === 'visual'"
            :versions="b.versions"
            :session-id="session.meta.id"
          />
          <TranscriptOutputFiles
            v-else-if="b.kind === 'files'"
            :tool="b.tool"
            :session-id="session.meta.id"
          />
          <TranscriptOutputFindings
            v-else-if="b.kind === 'findings'"
            :tool="b.tool"
            :session-id="session.meta.id"
          />
          <MarkdownBlock
            v-else-if="b.kind === 'text'"
            chat
            :data-passage="b.key"
            :text="b.text"
            :streaming="b.streaming"
            @contextmenu="context?.assistant($event, b.messageId, b.text)"
            @mousedown="react($event, b.messageId)"
            @dblclick="react($event, b.messageId)"
          />
          <template v-else>
            <div
              v-if="b.item.kind === 'user'"
              :data-passage="b.key"
              class="group/msg flex flex-col gap-1"
              @contextmenu="context?.user($event, b.item as UserItem)"
            >
              <TranscriptMessageUser
                :commands="commands"
                :text="b.item.text"
                :attachments="b.item.attachments"
              />
              <TranscriptMessageActions
                v-if="messages && hasActions(b.item)"
                delivery="read"
                :empty-text="!b.item.text.trim()"
                :at="b.item.at ?? 0"
                :busy="busy"
                :read-only="readOnly"
                :unsupported="session.meta.unsupported"
                :visible="lastUser === 'u:' + b.item.id"
                @copy="messages.copy((b.item as UserItem).text)"
                @rewind="messages.rewind(b.item.id)"
                @fork="messages.fork((b.item as UserItem).text, b.item.id)"
              />
            </div>
            <template v-else-if="b.item.kind === 'assistant'">
              <template
                v-for="(blk, i) in b.item.blocks"
                :key="i"
              >
                <!-- Reasoning the model kept to itself (signature only) has nothing to show. -->
                <TranscriptMessageThinking
                  v-if="blk.type === 'thinking' && (blk.text || (b.item.streaming && i === b.item.blocks.length - 1))"
                  :text="blk.text"
                  :duration-ms="blk.durationMs"
                  :streaming="b.item.streaming && i === b.item.blocks.length - 1"
                />
                <MarkdownBlock
                  v-else
                  chat
                  :data-passage="`assistant:${b.item.id}:tx${i}`"
                  :text="blk.text"
                  :streaming="b.item.streaming && i === b.item.blocks.length - 1"
                  @contextmenu="context?.assistant($event, b.item.id, blk.text)"
                  @mousedown="react($event, b.item.id)"
                  @dblclick="react($event, b.item.id)"
                />
              </template>
            </template>
            <!-- Plan mode entered: a line, like the other notices (the plan itself is a PlanCard) -->
            <div
              v-else-if="b.item.kind === 'tool' && b.item.name === 'EnterPlanMode'"
              class="flex items-center gap-2 text-[12px] text-muted"
            >
              <UiIcon
                name="info"
                :size="14"
              />{{ b.item.status === 'error' ? tt('Could not enter plan mode') : b.item.status === 'running' ? tt('Entering plan mode') : tt('Entered plan mode') }}
            </div>
            <!-- A chapter: a divider, and an entry in the table of contents -->
            <template v-else-if="b.item.kind === 'tool' && b.item.name === 'MarkChapter'">
              <div
                v-if="b.item.status !== 'error' && b.item.status !== 'interrupted'"
                class="flex items-center gap-3 text-[11.5px] text-muted"
                :data-chapter="b.item.id"
                :title="String(b.item.input.summary ?? '')"
              >
                <span class="h-px flex-1 bg-line" />
                {{ String(b.item.input.title ?? '') }}
                <span class="h-px flex-1 bg-line" />
              </div>
            </template>
            <TranscriptSessionCard
              v-else-if="b.item.kind === 'tool' && SESSION_CARD_TOOLS.has(b.item.name)"
              :tool="b.item"
              :session-id="session.meta.id"
              :read-only="readOnly"
            />
            <TranscriptToolCall
              v-else-if="b.item.kind === 'tool'"
              :verbose="view === 'verbose'"
              :tool="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptRequestPermission
              v-else-if="b.item.kind === 'permission' && (source !== 'relay' || b.item.state !== 'pending' || b.item.id === pendingRequest)"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptRequestQuestion
              v-else-if="b.item.kind === 'question' && (source !== 'relay' || b.item.state !== 'pending' || b.item.id === pendingRequest)"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptRequestSite
              v-else-if="b.item.kind === 'browserSite'"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptRequestComputer
              v-else-if="b.item.kind === 'computerAccess'"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptRequestSkill
              v-else-if="b.item.kind === 'demoSkillReview'"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptRequestPlan
              v-else-if="b.item.kind === 'plan' && (source !== 'relay' || b.item.state !== 'pending' || b.item.id === pendingRequest)"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptToolTodo
              v-else-if="b.item.kind === 'todos'"
              :todos="b.item.todos"
              :subagents="session.subagents"
              :tasks="session.tasks"
            />
            <TranscriptToolTask
              v-else-if="b.item.kind === 'task' && session.tasks[b.item.taskId ?? b.item.id]"
              :task="session.tasks[b.item.taskId ?? b.item.id]!"
              :session-id="session.meta.id"
              :end="!!b.item.end"
            />
            <TranscriptToolShell
              v-else-if="b.item.kind === 'shell' && !store.inlineShells[b.item.id]"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptSessionEvent
              v-else-if="turns && b.item.kind === 'notice'"
              :notice="b.item"
              :retrying="retrying || turns.blocked(b.item.id)"
              :read-only="readOnly"
              @retry="submitRetry(async () => { await turns?.retry(b.item.id) })"
              @switch-model="picker = 'model'"
            />
            <TranscriptSessionEvent
              v-else-if="b.item.kind === 'hook'"
              :hook="b.item"
            />
            <TranscriptToolWorktree
              v-else-if="b.item.kind === 'worktreeSetup'"
              :item="b.item"
              :session-id="session.meta.id"
            />
            <TranscriptSessionEvent
              v-else-if="b.item.kind === 'compact'"
              :compact="b.item"
            />
            <TranscriptSessionEvent
              v-else-if="turns && b.item.kind === 'turn'"
              :turn="b.item"
              :version="turns?.displayed.value.controls.get(b.item.id)"
              :read-only="readOnly"
              :speaking="speaking === b.item.id"
              :speech-loading="speechLoading === b.item.id"
              :read-hint="turns.readHint(b.item.id)"
              :no-fork="source === 'relay' || (!source && session.meta.unsupported.includes('fork'))"
              :answer="source === 'chat'"
              :fork-disabled="source === 'chat' && turns.blocked(b.item.id)"
              :retrying="retrying || turns.blocked(b.item.id)"
              @select="turns?.select(b.item.id, $event)"
              @react="turns.react(b.item.id, $event)"
              @copy="turns.copy(b.item.id)"
              @retry="submitRetry(async () => { await turns?.retry(b.item.id) })"
              @fork="turns.fork(b.item.id)"
              @read-aloud="turns.read(b.item.id)"
            />
            <div
              v-else-if="b.item.kind === 'rewound'"
              class="text-[12px] text-muted"
            >
              {{ tt('Rewound · {0} files restored', [b.item.filesRestored]) }}<template v-if="b.item.filesSkipped">
                {{ tt(', {0} skipped', [b.item.filesSkipped]) }}
              </template>
            </div>
          </template>
        </template>

        <div v-if="turns && canTryAgain">
          <UiButton
            size="md"
            :disabled="retrying"
            :aria-busy="retrying"
            @click="submitRetry(async () => { await turns?.tryAgain() })"
          >
            <UiIcon
              name="retry"
              :size="14"
            />
            {{ tt('Try again') }}
          </UiButton>
        </div>

        <div
          v-for="q in queued"
          :key="q.id"
          class="group/msg flex flex-col gap-1"
          :data-pending="q.delivery"
        >
          <TranscriptMessageUser
            :commands="commands"
            :text="q.text"
            :attachments="q.attachments"
            :queued="isWaiting(q.delivery)"
            :pending="!isWaiting(q.delivery)"
            @edit="messages?.edit(q.id)"
          />
          <TranscriptMessageActions
            :delivery="q.delivery"
            :empty-text="!q.text.trim()"
            :at="q.at"
            :position="q.position"
            :waiting="waiting"
            :busy="busy"
            :read-only="readOnly"
            :unsupported="source === 'chat' ? ['fork', 'rewind'] : session.meta.unsupported"
            :visible="lastUser === 'p:' + q.id"
            @copy="messages?.copy(q.text)"
            @fork="messages?.fork(q.text)"
            @cancel="messages?.cancel(q.id)"
            @send-now="messages?.sendNow(q.id)"
          />
        </div>

        <TranscriptToolTodo
          v-if="pinnedPlan"
          :todos="pinnedPlan.todos"
          :subagents="session.subagents"
          :tasks="session.tasks"
        />
        <TranscriptSessionNext
          v-if="nextStep"
          :tool="nextStep"
          :session-id="session.meta.id"
          @dismiss="dismissedBoxes[nextStep.id] = true"
        />
        <div
          v-if="working"
          class="flex items-center gap-[9px] text-[12.5px] whitespace-nowrap text-muted"
        >
          <UiMark
            :width="18"
            class="shrink-0"
          />
          <span class="min-w-0 truncate"><template v-if="activity"><span class="h-shimmer">{{ activity }}</span> · </template>{{ tt('{0} · {1} tok', [formatDuration(now - (session.turnStartedAt || now)), formatTokens(session.turnTokens)]) }}</span>
        </div>
      </div>
    </div>
    <TranscriptSessionChapters
      v-if="chapters.length"
      :key="session.meta.id"
      :chapters="chapters"
      @jump="jump"
    />
    <!-- Scrolled up: back to the newest message; the mark animates while the session is working. -->
    <button
      v-if="scrolledUp"
      type="button"
      :aria-label="working ? tt('Working · scroll to the latest') : tt('Scroll to the latest')"
      :title="working ? tt('Working · scroll to the latest') : tt('Scroll to the latest')"
      class="absolute bottom-9 left-1/2 flex h-9 -translate-x-1/2 items-center gap-2 rounded-box border border-line-strong bg-hover px-3 text-[12px] text-muted hover:text-strong"
      @click="toBottom()"
    >
      <UiMark
        v-if="working"
        :width="20"
      />
      <UiIcon
        v-else
        name="down"
        :size="14"
      />
    </button>
  </div>
</template>
