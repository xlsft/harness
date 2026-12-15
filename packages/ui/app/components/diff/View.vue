<script setup lang="ts">
// Edit diff (Diff.dc.html): unified or split, with the Unified / Split toggle in the header.
// `flush` drops the outer frame (diff pane sections); `commentable` lets the user attach review comments
// to lines of the unified view (v-model:comments, shared by every diff of the pane).
import { patchStats, type PatchHunk } from '~/utils/tools'
import { resolvePatchRows, resolveSplitRows, type PatchLine } from '~/lib/files/patch'
import { locateAnchor, type LineAnchor } from '~/utils/diffAnchor'
import type { DiffComment, ThreadEntry } from '~/lib/review'

const props = withDefaults(defineProps<{
  path: string
  hunks: PatchHunk[]
  verb?: string
  mode?: 'unified' | 'split'
  icon?: boolean
  flush?: boolean
  // No header (the diff pane draws one continuous diff with its own file separators and view menu).
  bare?: boolean
  commentable?: boolean
  // In the transcript: the body scrolls past 320px, as tool outputs do.
  capped?: boolean
  // Thread of a sent comment, with the agent's replies (the diff pane reads them from the transcript).
  threadOf?: (c: DiffComment) => ThreadEntry[]
}>(), { verb: 'Edit', mode: 'unified', icon: true, flush: false, bare: false, commentable: false, capped: false })

const comments = defineModel<DiffComment[]>('comments', { default: () => [] })
const emit = defineEmits<{ reply: [comment: DiffComment, text: string] }>()

// Reply boxes under sent comments, by comment id.
const replyText = reactive<Record<string, string>>({})
function sendReply(c: DiffComment) {
  const text = (replyText[c.id] ?? '').trim()
  if (!text) return
  emit('reply', c, text)
  replyText[c.id] = ''
}
function onReplyKey(e: KeyboardEvent, c: DiffComment) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    sendReply(c)
  }
}

const view = ref(props.mode)
watch(() => props.mode, m => view.value = m)
const stats = computed(() => patchStats(props.hunks))
// A file written from nothing has no old side to show next to the new one.
const createsFile = computed(() => props.hunks.every(h => h.oldLines === 0))

const PATCH_STYLE = {
  '+': { background: 'color-mix(in srgb, var(--color-ok) 12%, transparent)', marker: 'var(--color-ok)', color: 'var(--color-strong)' },
  '-': { background: 'color-mix(in srgb, var(--color-bad) 12%, transparent)', marker: 'var(--color-bad)', color: 'var(--color-strong)' },
  ' ': { background: 'transparent', marker: 'var(--color-muted)', color: 'var(--color-text)' }
}

const unified = computed(() => resolvePatchRows(props.hunks))
const split = computed(() => resolveSplitRows(unified.value))
const lines = computed(() => unified.value.filter(row => row.kind === 'line'))

type Anchor = Pick<DiffComment, 'side' | 'line' | 'code' | 'sign'>
const draft = ref<{ anchor: Anchor, text: string, id?: string } | null>(null)

function rowFor(anchor: LineAnchor) {
  return lines.value[locateAnchor(lines.value, anchor)]
}

const draftRow = computed(() => draft.value && rowFor(draft.value.anchor))
const commentsByLine = computed(() => {
  const byLine = new Map<PatchLine, DiffComment[]>()
  for (const comment of comments.value) {
    if (comment.path !== props.path) continue
    const row = rowFor(comment)
    if (!row) continue
    const entries = byLine.get(row)
    if (entries) entries.push(comment)
    else byLine.set(row, [comment])
  }
  return byLine
})

const root = ref<HTMLElement | null>(null)

function startComment(row: PatchLine, c?: DiffComment) {
  // A second click on the same line closes an empty box.
  if (!c && draftRow.value === row && !draft.value?.text.trim()) {
    draft.value = null
    return
  }
  const { side, line, code, sign } = c ?? row
  draft.value = { anchor: { side, line, code, sign }, text: c?.text ?? '', id: c?.id }
  // autofocus does not fire on a field inserted later.
  nextTick(() => root.value?.querySelector<HTMLTextAreaElement>('textarea[data-draft]')?.focus())
}

// Saves the draft where its anchor sits now (or where it was, when that line is gone from the diff).
function saveComment() {
  const d = draft.value
  if (!d) return
  const text = d.text.trim()
  if (d.id) {
    comments.value = text
      ? comments.value.map(c => c.id === d.id ? { ...c, text } : c)
      : comments.value.filter(c => c.id !== d.id)
  } else if (text) {
    const row = draftRow.value
    const a = row ?? d.anchor
    comments.value = [...comments.value, { id: `${props.path}:${a.side}:${a.line}:${Date.now()}`, path: props.path, line: a.line, side: a.side, hunk: row?.hunk ?? 0, sign: a.sign, code: a.code, text }]
  }
  draft.value = null
}
</script>

<template>
  <div
    ref="root"
    class="bg-surface"
    :class="bare ? '' : flush ? 'border-b border-default' : 'overflow-hidden border border-default'"
  >
    <div
      v-if="!bare"
      class="flex items-center gap-[9px] border-b border-default py-[7px] pr-2 pl-3 text-[12.5px] whitespace-nowrap text-muted"
    >
      <UiIcon
        v-if="icon"
        name="edit"
        class="shrink-0"
      />
      <span class="shrink-0">{{ verb }}</span><span
        class="min-w-0 truncate text-strong"
        :title="path"
      >{{ path }}</span>
      <span class="flex-1" />
      <span class="shrink-0 text-[11px] text-ok">+{{ stats.add }}</span><span class="shrink-0 text-[11px] text-bad">−{{ stats.del }}</span>
      <div
        v-if="!createsFile"
        class="flex shrink-0 overflow-hidden border border-default text-[11px]"
        role="group"
        :aria-label="tt('Diff view')"
      >
        <button
          type="button"
          class="rounded-none px-[7px] py-px"
          :class="view === 'unified' ? 'bg-raised text-strong' : 'text-muted'"
          @click="view = 'unified'"
        >
          {{ tt('Unified') }}
        </button>
        <button
          type="button"
          class="rounded-none px-[7px] py-px"
          :class="view === 'split' ? 'bg-raised text-strong' : 'text-muted'"
          @click="view = 'split'"
        >
          {{ tt('Split') }}
        </button>
      </div>
    </div>
    <div
      v-if="view === 'unified'"
      class="@container overflow-x-auto text-[12px] leading-[1.7]"
      :class="capped && 'max-h-80 overflow-y-auto'"
    >
      <!-- A draft whose line left the diff (the file changed under it): kept open here with its text. -->
      <DiffDraft
        v-if="commentable && draft && !draftRow"
        v-model="draft.text"
        :editing="!!draft.id"
        @save="saveComment"
        @cancel="draft = null"
      >
        <span class="text-[11px] text-muted">{{ tt('Line {0} changed:', [draft.anchor.line]) }} <span class="text-toned">{{ draft.anchor.code.trim() }}</span></span>
      </DiffDraft>
      <!-- Rows are as wide as the longest line, so backgrounds span the whole scroll width. -->
      <div class="w-max min-w-full">
        <template
          v-for="(r, i) in unified"
          :key="i"
        >
          <!-- Between the changed parts of a file: a rule (the line numbers jump there) -->
          <div
            v-if="r.kind === 'hunk'"
            class="h-px bg-line"
            :class="r.first && 'hidden'"
          />
          <template v-else>
            <div
              class="group/line relative flex font-mono whitespace-pre"
              :style="{ background: PATCH_STYLE[r.sign].background }"
            >
              <button
                v-if="commentable"
                type="button"
                :aria-label="tt('Comment on line {0}', [r.line])"
                class="absolute top-1/2 left-0.5 hidden size-4 -translate-y-1/2 items-center justify-center bg-accent text-on-accent group-hover/line:flex"
                @click="startComment(r)"
              >
                <UiIcon
                  name="plus"
                  :size="11"
                />
              </button>
              <span class="w-[38px] shrink-0 pr-1.5 text-right text-dimmed">{{ r.oldLine }}</span>
              <span class="w-[38px] shrink-0 pr-2.5 text-right text-dimmed">{{ r.newLine }}</span>
              <span
                class="w-3.5 shrink-0"
                :style="{ color: PATCH_STYLE[r.sign].marker }"
              >{{ r.sign === '-' ? '−' : r.sign }}</span>
              <span :style="{ color: PATCH_STYLE[r.sign].color }">{{ r.code }}</span>
            </div>
            <template v-if="commentable">
              <div
                v-for="c in commentsByLine.get(r)"
                v-show="draft?.id !== c.id"
                :key="c.id"
                class="sticky left-0 flex w-[100cqw] flex-col gap-1.5 border-y border-l-2 border-default border-l-accent bg-raised px-3 py-1.5 whitespace-pre-wrap text-toned"
              >
                <template v-if="c.sent && threadOf">
                  <template
                    v-for="(e, ei) in threadOf(c)"
                    :key="ei"
                  >
                    <div class="flex items-start gap-2">
                      <span class="w-10 shrink-0 text-[11px] text-muted">{{ tt('you') }}</span>
                      <span class="min-w-0 flex-1 text-strong">{{ e.text }}</span>
                    </div>
                    <div class="flex items-start gap-2">
                      <span class="w-10 shrink-0 text-[11px] text-accent">{{ tt('agent') }}</span>
                      <span
                        v-if="e.reply?.text"
                        class="max-h-60 min-w-0 flex-1 overflow-y-auto"
                      >{{ e.reply.text }}</span>
                      <span
                        v-else
                        class="inline-flex items-center gap-1.5 text-muted"
                      ><UiIcon
                        name="loading"
                        :size="12"
                        spin
                      />{{ e.reply ? 'working' : 'queued' }}</span>
                    </div>
                  </template>
                  <textarea
                    v-model="replyText[c.id]"
                    rows="1"
                    :placeholder="tt('Reply…')"
                    :aria-label="tt('Reply')"
                    class="ml-12 resize-none border border-default bg-surface px-2 py-1 text-[12px] leading-[1.6] text-strong outline-none placeholder:text-muted focus:border-accent"
                    @keydown="onReplyKey($event, c)"
                  />
                </template>
                <div
                  v-else
                  class="flex items-start gap-2"
                >
                  <span class="min-w-0 flex-1">{{ c.text }}</span>
                  <span
                    v-if="c.sent"
                    class="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted"
                  ><UiIcon
                    name="check"
                    :size="11"
                  />{{ tt('sent') }}</span>
                  <template v-else>
                    <button
                      type="button"
                      class="text-[11px] text-muted hover:text-strong"
                      @click="startComment(r, c)"
                    >
                      {{ tt('Edit') }}
                    </button>
                    <button
                      type="button"
                      class="text-[11px] text-muted hover:text-bad"
                      @click="comments = comments.filter(x => x.id !== c.id)"
                    >
                      {{ tt('Delete') }}
                    </button>
                  </template>
                </div>
              </div>
              <DiffDraft
                v-if="draft && draftRow === r"
                v-model="draft.text"
                :editing="!!draft.id"
                @save="saveComment"
                @cancel="draft = null"
              />
            </template>
          </template>
        </template>
      </div>
    </div>
    <div
      v-else
      class="overflow-x-auto text-[12px] leading-[1.7]"
      :class="capped && 'max-h-80 overflow-y-auto'"
    >
      <div
        v-if="commentable && comments.some(c => c.path === path)"
        class="border-b border-default px-3 py-1 text-[11.5px] text-muted"
      >
        {{ tt('Comments on this file show in the Unified view.') }}
      </div>
      <div
        v-for="(r, i) in split"
        :key="i"
        class="grid grid-cols-2 font-mono whitespace-pre"
        :class="r.separator && 'border-t border-line'"
      >
        <div
          v-for="(cell, column) in r.cells"
          :key="column"
          class="flex overflow-hidden first:border-r first:border-default"
          :style="cell ? { background: PATCH_STYLE[cell.sign].background } : { background: 'var(--color-hover)' }"
        >
          <span class="w-9 shrink-0 pr-2.5 text-right text-dimmed">{{ column === 0 ? cell?.oldLine : cell?.newLine }}</span>
          <span
            v-if="cell"
            :style="{ color: PATCH_STYLE[cell.sign].color }"
          >{{ cell.code }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
