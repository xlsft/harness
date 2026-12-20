<script setup lang="ts">
import { workMenu } from '~/composables/files/useWorkMenu'
import { DIFF_MODES, resolveDiffTabs, type DiffMode } from '~/lib/files/diff.mode'
import { patchStats, type PatchHunk } from '~/utils/tools'
import { resolvePatchRows, resolveSplitRows } from '~/lib/files/patch'
import { useDiffComments } from '~/composables/review/useDiffComments'
import type { DiffComment, ThreadEntry } from '~/lib/review'

const props = withDefaults(defineProps<{
  path: string
  hunks: PatchHunk[]
  verb?: string
  mode?: DiffMode
  icon?: boolean
  flush?: boolean
  // No header (the diff pane draws one continuous diff with its own file separators and view menu).
  bare?: boolean
  commentable?: boolean
  // In the transcript: the body scrolls past 320px, as tool outputs do.
  capped?: boolean
  // Thread of a sent comment, with the agent's replies (the diff pane reads them from the transcript).
  threadOf?: (c: DiffComment) => ThreadEntry[]
}>(), { verb: 'Edit', mode: DIFF_MODES[0], icon: true, flush: false, bare: false, commentable: false, capped: false })

const comments = defineModel<DiffComment[]>('comments', { default: () => [] })
const emit = defineEmits<{ reply: [comment: DiffComment, text: string] }>()

const view = ref<DiffMode>(props.mode)
const tabs = computed(resolveDiffTabs)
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
const { draft, draftRow, replies, commentsByLine, hasComments, actions } = useDiffComments(
  props, unified, comments, (comment, text) => emit('reply', comment, text)
)
</script>

<template>
  <div
    class="bg-surface"
    :class="bare ? '' : flush ? 'border-b border-default' : 'overflow-hidden border border-default'"
    @contextmenu="workMenu.patch($event, path, hunks)"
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
        class="min-w-0 truncate text-strong select-all"
        :title="path"
      >{{ path }}</span>
      <span class="flex-1" />
      <span class="shrink-0 text-[11px] text-ok">+{{ stats.add }}</span><span class="shrink-0 text-[11px] text-bad">−{{ stats.del }}</span>
      <UiTabs
        v-if="!createsFile"
        v-model="view"
        :tabs="tabs"
        :label="tt('Diff view')"
        class="shrink-0"
      />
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
        @save="actions.save"
        @cancel="actions.cancel"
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
                @click="actions.open(r)"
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
              <span
                class="select-text"
                :style="{ color: PATCH_STYLE[r.sign].color }"
              >{{ r.code }}</span>
            </div>
            <template v-if="commentable">
              <DiffThread
                v-for="comment in commentsByLine.get(r)"
                v-show="draft?.id !== comment.id"
                :key="comment.id"
                v-model="replies[comment.id]"
                :comment="comment"
                :entries="comment.sent ? threadOf?.(comment) : undefined"
                @reply="actions.reply(comment)"
                @edit="actions.open(r, comment)"
                @remove="actions.remove(comment.id)"
              />
              <DiffDraft
                v-if="draft && draftRow === r"
                :key="draft.id"
                v-model="draft.text"
                :editing="!!draft.id"
                @save="actions.save"
                @cancel="actions.cancel"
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
        v-if="commentable && hasComments"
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
            class="select-text"
            :style="{ color: PATCH_STYLE[cell.sign].color }"
          >{{ cell.code }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
