<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/components/layout/panel/Panel.vue'
import { useFilesStore } from '~/stores/files.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionDiff } from '~/composables/useSessionDiff'
import type { SessionState } from '~/lib/session/types'
import type { DiffComment } from '~/lib/review'
import { isDesktop, openWithDefaultApp, revealInFolder } from '~~/modules/platform/desktop'
import { Virtualizer, VList } from 'virtua/vue'
import { diff } from '~/lib/files/diff'
import { threads } from '~/lib/files/threads'
import type { DiffBaseChoice, DiffBases } from '~/lib/files/sessionDiff'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()
const store = useSessionStore()
const workspace = useFilesStore()
const connection = useConnectionStore()

// Comments survive closing and reopening the pane within the session (not a reload).
const comments = useState<DiffComment[]>(`diff-comments-${props.session.meta.id}`, () => [])
// Saved comments that have not gone out yet are sent right away, then marked; each keeps the message
// that carried it, to find the agent's answer.
watch(comments, async (list) => {
  const fresh = list.filter(c => !c.sent)
  if (!fresh.length) return
  const message = threads.format(fresh, props.session.meta.cwd)
  comments.value = list.map(c => c.sent ? c : { ...c, sent: true, thread: [{ text: c.text, message }] })
  await store.send(props.session.meta.id, message)
})

const threadOf = (comment: DiffComment) => threads.resolve(comment, props.session.items)

// A reply continues the thread: same line, the user's new words.
async function onReply(c: DiffComment, text: string) {
  const message = threads.format([{ ...c, text }], props.session.meta.cwd)
  comments.value = comments.value.map(x => x.id === c.id ? { ...x, thread: [...(x.thread ?? []), { text, message }] } : x)
  await store.send(props.session.meta.id, message)
}

const {
  sid, live, base, refreshing, review, groups, summary, rows, step,
  refresh, pickBase: compare, toggleViewed, isCollapsed, hunksOf, noHunks, visibleLines, hiddenLines, showMore
} = useSessionDiff(() => props.session)
const remote = computed<boolean>(() => !!props.session.meta.remote)

// The comparison menu: the choices come from the client when it opens.
const baseMenu = ref(false)
const baseSub = ref<'' | 'ref' | 'commits'>('')
const bases = ref<DiffBases | null>(null)
const branchFilter = ref('')
watch(baseMenu, async (on) => {
  baseSub.value = ''
  branchFilter.value = ''
  if (!on || remote.value || !connection.version) return
  bases.value = await workspace.listBases(sid.value).catch(() => bases.value)
})
const branches = computed(() => {
  const q = branchFilter.value.trim().toLowerCase()
  return (bases.value?.branches ?? []).filter(b => !q || b.name.toLowerCase().includes(q))
})
function pickBase(b: DiffBaseChoice) {
  baseMenu.value = false
  compare(b)
}
const baseTitle = computed(() => live.value?.baseLabel ? `${live.value.baseLabel} → ${live.value.headLabel || 'working tree'}` : '')

const VIEW_KEY = 'harness-diff-view'
const view = ref<'unified' | 'split'>('unified')
const viewMenu = ref(false)
onMounted(() => {
  try {
    if (localStorage.getItem(VIEW_KEY) === 'split') view.value = 'split'
  } catch {
    // Storage unavailable: unified.
  }
})
function setView(v: 'unified' | 'split') {
  view.value = v
  viewMenu.value = false
  try {
    localStorage.setItem(VIEW_KEY, v)
  } catch {
    // Not remembered.
  }
}

const fileMenu = ref('')
const desktop = isDesktop()
const copyMenu = ref(false)
const { openPane } = usePanes()
const filesOpen = useState<string>('files-open-path', () => '')
const attach = useState<string[]>('composer-attach', () => [])

function openFile(path: string) {
  filesOpen.value = path
  openPane('files')
  fileMenu.value = ''
}

// Show: scroll to one file's changes (expanded), or to the top for the whole diff.
const list = ref<InstanceType<typeof VList> | null>(null)
const { target: showTarget } = useShow()
watch(showTarget, async (t) => {
  if (t?.kind !== 'diff') return
  showTarget.value = null
  if (t.path) review.value.collapsed[t.path] = false
  await nextTick()
  const at = t.path ? rows.value.findIndex(r => r.kind === 'file' && r.group.path === t.path) : -1
  list.value?.scrollToIndex(Math.max(at, 0))
}, { immediate: true })

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // Clipboard unavailable (insecure context): nothing to do.
  }
  copyMenu.value = false
  fileMenu.value = ''
}
</script>

<template>
  <UiPanel
    :label="tt('Changes')"
    :controls="controls"
  >
    <template #title>
      <span
        v-if="!baseTitle"
        class="font-display text-[13px] text-strong"
      >{{ tt('Changes') }}</span>
      <UiMenu
        v-else
        v-model:open="baseMenu"
        :label="tt('Compare with')"
        align="start"
        size="lg"
      >
        <template #trigger>
          <button
            type="button"
            :aria-label="tt('Compare with')"
            class="flex min-w-0 items-center gap-1.5 px-1.5 py-1 font-display text-[13px] text-strong hover:bg-hover"
            :class="baseMenu && 'bg-hover'"
          >
            <span class="truncate">{{ baseTitle }}</span>
            <UiIcon
              name="down"
              :size="12"
              class="shrink-0 text-muted"
            />
          </button>
        </template>
        <UiMenuItem
          role="menuitemradio"
          :checked="base.kind === 'all'"
          :value="bases?.defaultLabel ? `vs ${bases.defaultLabel}` : ''"
          reserve
          @click="pickBase({ kind: 'all' })"
        >
          {{ tt('All changes') }}
        </UiMenuItem>
        <UiMenuItem
          v-if="bases?.inGit"
          role="menuitemradio"
          :checked="base.kind === 'uncommitted'"
          reserve
          @click="pickBase({ kind: 'uncommitted' })"
        >
          {{ tt('Uncommitted changes') }}
        </UiMenuItem>
        <template v-if="bases?.inGit">
          <div class="my-1 h-px bg-line-strong" />
          <UPopover
            :open="baseSub === 'ref'"
            :content="{ side: 'right', align: 'start', sideOffset: 4 }"
            @update:open="baseSub = $event ? 'ref' : ''"
          >
            <UiMenuItem
              sub
              :value="base.kind === 'ref' ? base.ref : bases.defaultLabel"
            >
              {{ tt('Compare against') }}
            </UiMenuItem>
            <template #content>
              <div class="flex max-h-[320px] w-[260px] flex-col border border-accented bg-hover text-[12.5px]">
                <input
                  v-model="branchFilter"
                  :aria-label="tt('Filter branches')"
                  :placeholder="tt('Filter branches')"
                  class="border-b border-default bg-transparent px-[9px] py-1.5 outline-none"
                >
                <div class="min-h-0 flex-1 overflow-y-auto py-1">
                  <Virtualizer
                    v-slot="{ item: b }"
                    :data="branches"
                  >
                    <UiMenuItem
                      :key="b.name"
                      role="menuitemradio"
                      :checked="base.kind === 'ref' && base.ref === b.name"
                      reserve
                      @click="pickBase({ kind: 'ref', ref: b.name })"
                    >
                      {{ b.name }}
                    </UiMenuItem>
                  </Virtualizer>
                </div>
              </div>
            </template>
          </UPopover>
          <UPopover
            :open="baseSub === 'commits'"
            :content="{ side: 'right', align: 'start', sideOffset: 4 }"
            @update:open="baseSub = $event ? 'commits' : ''"
          >
            <UiMenuItem
              sub
              :value="String(bases.commits.length)"
              :disabled="!bases.commits.length"
            >
              {{ tt('Commits') }}
            </UiMenuItem>
            <template #content>
              <div class="h-[320px] max-h-[60vh] w-[340px] overflow-y-auto border border-accented bg-hover py-1 text-[12.5px]">
                <Virtualizer
                  v-slot="{ item: c }"
                  :data="bases.commits"
                >
                  <UiMenuItem
                    :key="c.sha"
                    role="menuitemradio"
                    :checked="base.kind === 'commit' && base.sha === c.sha"
                    :value="c.sha.slice(0, 7)"
                    reserve
                    @click="pickBase({ kind: 'commit', sha: c.sha })"
                  >
                    <span class="block max-w-[210px] truncate">{{ c.subject }}</span>
                  </UiMenuItem>
                </Virtualizer>
              </div>
            </template>
          </UPopover>
        </template>
      </UiMenu>
      <span
        v-if="live?.large"
        class="ml-1.5 shrink-0 border border-line px-1.5 py-px text-[11px] text-muted"
        :title="tt('A large diff: files stay collapsed until you open them')"
      >{{ tt('Large diff') }}</span>
    </template>
    <template #actions>
      <UiIconButton
        v-if="!remote"
        icon="refresh"
        :label="tt('Refresh')"
        :size="30"
        :class="refreshing && 'text-muted'"
        @click="refresh"
      />
      <UiMenu
        v-model:open="viewMenu"
        :label="tt('Diff view')"
        size="sm"
      >
        <template #trigger>
          <UiIconButton
            icon="list"
            :label="tt('Diff view')"
            :size="30"
            :pressed="viewMenu"
          />
        </template>
        <UiMenuItem
          v-for="v in (['unified', 'split'] as const)"
          :key="v"
          role="menuitemradio"
          :checked="view === v"
          reserve
          @click="setView(v)"
        >
          {{ v === 'unified' ? tt('Unified') : tt('Split') }}
        </UiMenuItem>
      </UiMenu>
    </template>
    <UiEmpty
      v-if="!groups.length"
      variant="panel"
      icon="diff"
      :title="tt('No changes yet')"
      :description="live ? tt('Files changed in this session show up here for review.') : tt('Edits the agent makes in this session show up here for review.')"
    />
    <VList
      v-else
      ref="list"
      v-slot="{ item: row }"
      :data="rows"
      class="min-h-0 flex-1"
    >
      <TranscriptDiffSummary
        v-if="row.kind === 'summary'"
        :files="summary"
        flush
        total-only
      />
      <div
        v-else-if="row.kind === 'truncated'"
        class="border-b border-default px-3 py-[5px] text-[12px] text-muted"
      >
        {{ tt('Too many changed files: showing the first {0}.', [groups.length]) }}
      </div>
      <section
        v-else
        :key="row.group.path"
        class="border-b border-default"
      >
        <div
          :title="row.group.oldPath ? `${row.group.oldPath} → ${row.group.path}` : row.group.path"
          class="sticky top-0 z-10 flex cursor-pointer items-center gap-2 border-b border-default bg-surface py-[3px] pr-1.5 pl-2 text-[12px] text-toned"
          @click="review.collapsed[row.group.path] = !isCollapsed(row.group.path)"
        >
          <UiIcon
            name="down"
            :size="12"
            class="shrink-0 text-muted transition-transform"
            :class="isCollapsed(row.group.path) && '-rotate-90'"
          />
          <span
            class="w-3 shrink-0"
            :class="row.group.kind === 'A' ? 'text-ok' : row.group.kind === 'D' ? 'text-bad' : 'text-warn'"
          >{{ row.group.kind }}</span>
          <span
            class="min-w-0 flex-1 truncate"
            :class="review.viewed[row.group.path] && 'text-muted'"
          >{{ row.group.label }}</span>
          <span class="text-ok">+{{ row.group.stats.add }}</span><span class="text-bad">−{{ row.group.stats.del }}</span>
          <div
            class="flex items-center"
            @click.stop
          >
            <UiIconButton
              icon="check"
              :label="review.viewed[row.group.path] ? tt('Mark as not viewed') : tt('Mark as viewed')"
              :size="26"
              :icon-size="13"
              :pressed="review.viewed[row.group.path]"
              :class="review.viewed[row.group.path] && 'text-accent'"
              @click="toggleViewed(row.group.path)"
            />
            <UiIconButton
              icon="arrow-up-right"
              :label="tt('Open file')"
              :size="26"
              :icon-size="13"
              @click="openFile(row.group.path)"
            />
            <UiMenu
              :open="fileMenu === row.group.path"
              :label="tt('File actions')"
              size="lg"
              @update:open="fileMenu = $event ? row.group.path : ''"
            >
              <template #trigger>
                <UiIconButton
                  icon="more"
                  :label="tt('File actions')"
                  :size="26"
                  :icon-size="13"
                  :pressed="fileMenu === row.group.path"
                />
              </template>
              <UiMenuItem @click="attach = [...attach, diff.relative(row.group.path, session.meta.cwd)]; fileMenu = ''">
                {{ tt('Attach as context') }}
              </UiMenuItem>
              <UiMenu
                v-model:open="copyMenu"
                :label="tt('Copy')"
                side="left"
                align="start"
                size="sm"
              >
                <template #trigger>
                  <UiMenuItem sub>
                    {{ tt('Copy') }}
                  </UiMenuItem>
                </template>
                <UiMenuItem @click="copy(diff.relative(row.group.path, session.meta.cwd))">
                  {{ tt('Relative path') }}
                </UiMenuItem>
                <UiMenuItem @click="copy(row.group.path)">
                  {{ tt('Absolute path') }}
                </UiMenuItem>
                <UiMenuItem @click="copy(diff.format(row.group.label, hunksOf(row.group)))">
                  {{ tt('Diff') }}
                </UiMenuItem>
              </UiMenu>
              <div class="my-1 h-px bg-line-strong" />
              <UiMenuItem @click="openFile(row.group.path)">
                {{ tt('Show whole file') }}
              </UiMenuItem>
              <UiMenuItem @click="toggleViewed(row.group.path); fileMenu = ''">
                {{ review.viewed[row.group.path] ? tt('Mark as not viewed') : tt('Mark as viewed') }}
              </UiMenuItem>
              <div class="my-1 h-px bg-line-strong" />
              <UiMenuItem @click="openFile(row.group.path)">
                {{ tt('Open file') }}
              </UiMenuItem>
              <UiMenuItem
                :disabled="!desktop"
                :value="desktop ? '' : 'desktop'"
                @click="desktop && (openWithDefaultApp(row.group.path), fileMenu = '')"
              >
                {{ tt('Open in default app') }}
              </UiMenuItem>
              <UiMenuItem
                :disabled="!desktop"
                :value="desktop ? '' : 'desktop'"
                @click="desktop && (revealInFolder(row.group.path), fileMenu = '')"
              >
                {{ tt('Show in Finder') }}
              </UiMenuItem>
            </UiMenu>
          </div>
        </div>
        <div
          v-if="!isCollapsed(row.group.path) && noHunks(row.group)"
          class="px-3 py-2 text-[12px] text-muted"
        >
          {{ noHunks(row.group) }}
        </div>
        <template v-else-if="!isCollapsed(row.group.path)">
          <TranscriptDiffView
            v-model:comments="comments"
            :path="row.group.path"
            :hunks="visibleLines(row.group)"
            :mode="view"
            :thread-of="threadOf"
            bare
            commentable
            @reply="onReply"
          />
          <button
            v-if="hiddenLines(row.group)"
            type="button"
            class="w-full border-t border-default px-3 py-1.5 text-left text-[12px] text-muted hover:bg-hover"
            @click="showMore(row.group.path)"
          >
            {{ tt('Show {0} more of {1} lines', [Math.min(hiddenLines(row.group), step), hiddenLines(row.group)]) }}
          </button>
        </template>
      </section>
    </VList>
  </UiPanel>
</template>
