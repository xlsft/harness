<script setup lang="ts">
import type { PaneName } from '~/composables/usePanes'
import { useFileWorkspace } from '~/composables/useFileWorkspace'
import { useEnvironmentStore } from '~/stores/environment.store'
import { useConnectionStore } from '~/stores/connection.store'
import { Virtualizer } from 'virtua/vue'
import { usePanes } from '~/composables/usePanes'
import type { SessionState } from '~/lib/session/types'
import type { GitStatus } from '~/lib/files/types'
import {
  absolutePath, baseName, dirName, relativePath, showTargetFile,
  statusOf, type TreeRow
} from '~/lib/files/tree'
import { isDesktop, openWithDefaultApp, pickFolder, revealInFolder } from '~~/modules/platform/desktop'

const props = defineProps<{ pane?: PaneName, session: SessionState, menu?: string }>()

const environment = useEnvironmentStore()
const connection = useConnectionStore()
const toast = useToast()
const { closePane } = usePanes()
const { show } = useShow()
const { openTerminal } = useTerminalRequests()
const desktop = isDesktop()
const attach = useState<string[]>('composer-attach', () => [])

const {
  sid, remote, settings, vs, roots, rootsError, rows, status, reading, readErrors, selectedContent,
  query, searching, hits, loadRoots, refresh, expand, toggle, reveal, openFile, selectTab, closeTab
} = useFileWorkspace(() => props.session)

function message(e: unknown) {
  return e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e)
}

// The session's folder is gone (moved or deleted): the session can move to another one, as from the details.
const folderGone = computed(() => !!roots.value.find(r => r.path === props.session.meta.cwd)?.missing)
const browsing = ref(false)
async function chooseFolder() {
  if (isDesktop()) await folderChosen(await pickFolder(props.session.meta.cwd))
  else browsing.value = true
}
async function folderChosen(path: string | null) {
  browsing.value = false
  if (!path || !connection.version) return
  try {
    await environment.changeFolder(sid.value, path)
    vs.value.expanded = []
    await loadRoots()
  } catch (e) {
    toast.add({ title: tt('Could not change the folder'), description: message(e), color: 'error' })
  }
}

// --- Tree ---
const treeRef = ref<{ reveal: (path: string) => void } | null>(null)

async function revealInTree(path: string) {
  if (await reveal(path)) treeRef.value?.reveal(path)
}

// --- Tabs ---
// Lines Show asked for, per file, and a counter to scroll to them again.
const shownLines = ref<Record<string, { start: number, end: number }>>({})
const scrollRequest = ref(0)

function onTreeOpen(r: TreeRow, pin: boolean) {
  if (r.deleted) {
    toast.add({ title: `${r.name} was deleted`, description: tt('Open it in the diff to see what it had.'), color: 'neutral' })
    return
  }
  openFile(r.path, pin)
}

const source = computed({
  get: () => !!vs.value.source[vs.value.selected],
  set: (v: boolean) => {
    vs.value.source = { ...vs.value.source, [vs.value.selected]: v }
  }
})
const canToggleSource = computed(() => {
  const c = selectedContent.value
  if (!c || c.binary) return false
  return /\.(md|markdown|mdx|svg)$/i.test(vs.value.selected)
})

// The breadcrumb: the root's name, then the path inside it.
const crumbs = computed(() => vs.value.selected ? relativePath(vs.value.selected, roots.value).split('/') : [])

// --- Opening from elsewhere ---
function cwd() {
  return roots.value[0]?.path ?? props.session.meta.cwd
}

// Show: open the file (kept, not a preview), then scroll to its lines, highlighted.
const { target: showTarget } = useShow()
watch(showTarget, (t) => {
  if (t?.kind !== 'file' || remote.value) return
  showTarget.value = null
  const { path, lines } = showTargetFile(t, cwd())
  if (lines) shownLines.value = { ...shownLines.value, [path]: lines }
  else {
    const { [path]: _l, ...rest } = shownLines.value
    shownLines.value = rest
  }
  openFile(path, true)
  scrollRequest.value++
  void revealInTree(path)
}, { immediate: true })

// "Open file" from other panes (diff).
const filesOpen = useState<string>('files-open-path', () => '')
watch(filesOpen, (p) => {
  if (!p || remote.value) return
  filesOpen.value = ''
  const path = absolutePath(p, cwd())
  openFile(path, true)
  void revealInTree(path)
}, { immediate: true })
// The roots arrive after a request that came in first: reveal it then.
watch(roots, () => vs.value.selected && void revealInTree(vs.value.selected))

async function openHit(hit: { path: string, dir: boolean }) {
  query.value = ''
  if (hit.dir) {
    await revealInTree(hit.path)
    expand(hit.path)
    treeRef.value?.reveal(hit.path)
    return
  }
  openFile(hit.path, true)
  await revealInTree(hit.path)
}

// --- Actions ---
interface Action { label: string, run: () => unknown, sep?: boolean }
const menuAt = ref<{ x: number, y: number } | null>(null)
const menuRow = ref<{ path: string, dir: boolean, git: GitStatus, name: string } | null>(null)
const menuOpen = computed({
  get: () => !!menuRow.value,
  set: (v: boolean) => {
    if (!v) menuRow.value = null
  }
})
const section = ref<HTMLElement | null>(null)

function openMenu(target: { path: string, dir: boolean, git: GitStatus, name: string }, at: { x: number, y: number }) {
  const box = section.value?.getBoundingClientRect()
  const w = 220
  const x = box ? Math.min(at.x - box.left, box.width - w - 4) : at.x
  const y = box ? at.y - box.top : at.y
  menuAt.value = { x: Math.max(4, x), y }
  menuRow.value = target
}

function onRowMenu(r: TreeRow, at: { x: number, y: number }) {
  openMenu({ path: r.path, dir: r.kind === 'dir', git: r.git, name: r.name }, at)
}

function onTabMenu(path: string, e: MouseEvent) {
  openMenu({ path, dir: false, git: statusOf(path, status.value), name: baseName(path) }, { x: e.clientX, y: e.clientY })
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: tt('Copied {0}', [what]), color: 'neutral' })
  } catch {
    toast.add({ title: tt('Could not copy'), description: tt('The clipboard is not available here.'), color: 'error' })
  }
}

// An @mention for the composer: relative to the session's cwd when inside it.
function mention(path: string) {
  const c = props.session.meta.cwd.replace(/\/+$/, '')
  const root = cwd().replace(/\/+$/, '')
  for (const base of [root, c]) {
    if (base && path.startsWith(`${base}/`)) return path.slice(base.length + 1)
  }
  return path
}

const actions = computed<Action[]>(() => {
  const t = menuRow.value
  if (!t) return []
  const out: Action[] = []
  if (!t.dir) out.push({ label: tt('Open'), run: () => openFile(t.path, true) })
  if (!t.dir && t.git) out.push({ label: tt('Open in diff'), run: () => show({ kind: 'diff', path: t.path }) })
  out.push(
    { label: tt('Attach as context'), run: () => (attach.value = [...attach.value, mention(t.path)]), sep: true },
    { label: tt('Copy path'), run: () => copy(t.path, 'path'), sep: true },
    { label: tt('Copy relative path'), run: () => copy(relativePath(t.path, roots.value), 'relative path') }
  )
  if (desktop) {
    out.push({ label: tt('Reveal in Finder'), run: () => revealInFolder(t.path), sep: true })
    if (!t.dir) out.push({ label: tt('Open in default app'), run: () => openWithDefaultApp(t.path) })
  }
  out.push({ label: tt('Open in terminal'), run: () => openTerminal(t.dir ? t.path : dirName(t.path)), sep: !desktop })
  return out
})

async function runAction(a: Action) {
  menuRow.value = null
  try {
    await a.run()
  } catch (e) {
    toast.add({ title: tt('Could not {0}', [a.label.toLowerCase()]), description: message(e), color: 'error' })
  }
}

// --- Settings menu ---
const settingsOpen = ref(false)
const TAB_SIZES = [2, 4, 8]

const remoteText = computed(() => {
  const device = props.session.meta.deviceName || 'another machine'
  return `This session runs on ${device}. Its files can only be browsed on that machine.`
})
</script>

<template>
  <section
    ref="section"
    :aria-label="tt('Files')"
    class="relative flex h-full flex-col overflow-hidden bg-default"
  >
    <div class="flex h-[44px] shrink-0 items-stretch border-b border-line pr-1.5">
      <div class="flex items-center px-3 font-display text-[13px] text-strong">
        {{ tt('Files') }}
      </div>
      <div
        role="tablist"
        :aria-label="tt('Open files')"
        class="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]"
      >
        <PaneTab
          v-for="t in vs.tabs"
          :key="t.path"
          :selected="t.path === vs.selected"
          :italic="!t.pinned"
          :title="t.path"
          class="gap-2 px-3"
          @select="selectTab(t.path)"
          @close="closeTab(t.path)"
          @dblclick="t.pinned = true"
          @contextmenu.prevent="onTabMenu(t.path, $event)"
        >
          {{ baseName(t.path) }}
        </PaneTab>
      </div>
      <span class="flex-1" />
      <div class="flex items-center gap-[2px]">
        <UiIconButton
          :size="30"
          icon="refresh"
          :label="tt('Refresh')"
          :disabled="remote"
          @click="refresh()"
        />
        <UiIconButton
          :size="30"
          icon="list"
          :label="tt('Toggle file tree')"
          :pressed="settings.tree"
          :aria-pressed="settings.tree"
          @click="settings.tree = !settings.tree"
        />
        <UiIconButton
          :size="30"
          icon="more"
          :label="tt('Files settings')"
          white
          :pressed="settingsOpen"
          data-menu-anchor
          @click="settingsOpen = !settingsOpen"
        />
        <PaneFullButton
          v-if="pane"
          :pane="pane"
          :session-id="session.meta.id"
        />
        <UiIconButton
          :size="30"
          icon="close"
          :label="tt('Close files')"
          @click="closePane('files')"
        />
      </div>
    </div>

    <div
      v-if="remote"
      class="flex flex-1 flex-col items-center justify-center gap-2.5 p-5 text-center"
    >
      <UiIcon
        name="monitor"
        :size="26"
        class="text-muted"
      />
      <span class="text-[13px] text-strong">{{ tt('Files are on another machine') }}</span>
      <span class="max-w-[360px] text-[12px] text-muted">{{ remoteText }}</span>
    </div>

    <div
      v-else
      class="flex min-h-0 flex-1"
    >
      <div class="flex min-w-0 flex-1 flex-col">
        <div class="flex h-[38px] shrink-0 items-center gap-2 border-b border-line px-3.5 text-[12px] text-muted">
          <span
            class="min-w-0 flex-1 truncate"
            :title="vs.selected"
          >
            <template
              v-for="(c, i) in crumbs"
              :key="i"
            >
              <span
                v-if="i"
                class="px-1 text-dimmed"
              >/</span>
              <span :class="i === crumbs.length - 1 && 'text-toned'">{{ c }}</span>
            </template>
          </span>
          <button
            v-if="canToggleSource"
            type="button"
            :aria-label="source ? tt('Show preview') : tt('Show source')"
            :title="source ? tt('Show preview') : tt('Show source')"
            :aria-pressed="source"
            class="flex size-[26px] items-center justify-center border border-line text-strong"
            :class="source ? 'bg-raised' : 'hover:bg-hover'"
            @click="source = !source"
          >
            <UiIcon
              name="code"
              :size="14"
            />
          </button>
          <button
            v-if="vs.selected"
            type="button"
            :aria-label="tt('File actions')"
            :title="tt('Actions')"
            data-menu-anchor
            class="flex size-[26px] items-center justify-center text-muted hover:text-strong"
            @click="onTabMenu(vs.selected, $event)"
          >
            <UiIcon
              name="more"
              :size="14"
            />
          </button>
        </div>

        <FilesFileViewer
          v-model:source="source"
          :path="vs.selected"
          :content="selectedContent"
          :loading="!!reading[vs.selected]"
          :error="readErrors[vs.selected] ?? ''"
          :wrap="settings.wrap"
          :tab-size="settings.tabSize"
          :lines="shownLines[vs.selected] ?? null"
          :scroll-request="scrollRequest"
          :desktop="desktop"
          @copy-path="copy(vs.selected, 'path')"
          @open-app="openWithDefaultApp(vs.selected)"
        />
      </div>

      <div
        v-if="settings.tree"
        class="flex min-h-0 w-[260px] shrink-0 flex-col border-l border-line"
      >
        <div class="border-b border-line p-2">
          <label class="flex h-[30px] items-center gap-2 border border-line bg-surface px-[9px] text-[12px] focus-within:border-accent">
            <UiIcon
              :name="searching ? 'loading' : 'search'"
              :spin="searching"
              :size="13"
              class="text-muted"
            />
            <span class="sr-only">{{ tt('Filter files') }}</span>
            <input
              v-model="query"
              type="text"
              spellcheck="false"
              :placeholder="tt('Go to file')"
              class="min-w-0 flex-1 truncate bg-transparent text-strong outline-none placeholder:text-muted"
              @keydown.esc="query = ''"
              @keydown.enter="hits[0] && openHit(hits[0])"
            >
            <button
              type="button"
              :aria-label="settings.showIgnored ? tt('Hide ignored files') : tt('Show ignored files')"
              :title="settings.showIgnored ? tt('Hide ignored files') : tt('Show ignored files')"
              :aria-pressed="settings.showIgnored"
              class="flex size-5 shrink-0 items-center justify-center"
              :class="settings.showIgnored ? 'text-accent' : 'text-muted hover:text-strong'"
              @click.prevent="settings.showIgnored = !settings.showIgnored"
            >
              <UiIcon
                name="filter"
                :size="13"
              />
            </button>
          </label>
        </div>

        <div
          v-if="folderGone"
          class="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-[12.5px]"
        >
          <span class="text-strong">{{ tt('This folder doesn\'t seem to exist anymore') }}</span>
          <span class="break-all text-muted">{{ session.meta.cwd }}</span>
          <UiButton
            size="md"
            @click="chooseFolder"
          >
            {{ tt('Switch to another folder') }}
          </UiButton>
          <UModal
            :open="browsing"
            :ui="{ content: 'w-auto max-w-none bg-transparent ring-0' }"
            @update:open="(v: boolean) => !v && (browsing = false)"
          >
            <template #content>
              <SessionCreateDirectoryBrowser
                start=""
                @pick="folderChosen"
                @close="browsing = false"
              />
            </template>
          </UModal>
        </div>

        <div
          v-else-if="rootsError && !roots.length"
          class="p-3 text-[12px] text-muted"
          role="alert"
        >
          {{ rootsError }}
        </div>

        <div
          v-else-if="query.trim()"
          role="listbox"
          :aria-label="tt('Matching files')"
          class="min-h-0 flex-1 overflow-y-auto p-1 text-[12.5px]"
        >
          <Virtualizer
            v-slot="{ item: h }"
            :data="hits"
            :item-size="26"
            :start-margin="4"
          >
            <div
              :key="h.path"
              role="option"
              :aria-selected="h.path === vs.selected"
              :title="h.path"
              class="flex h-[26px] cursor-pointer items-center gap-[7px] overflow-hidden px-1.5 whitespace-nowrap text-toned hover:bg-hover"
              @click="openHit(h)"
            >
              <UiIcon
                :name="h.dir ? 'folder' : 'file'"
                :size="13"
                class="text-muted"
              />
              <span class="shrink-0 text-strong">{{ baseName(h.rel) }}</span>
              <span class="truncate text-[11.5px] text-muted">{{ h.rel.includes('/') ? h.rel.slice(0, h.rel.lastIndexOf('/')) : '' }}</span>
            </div>
          </Virtualizer>
          <div
            v-if="!hits.length && !searching"
            class="px-2 py-1.5 text-[12px] text-muted"
          >
            {{ tt('No matching files') }}
          </div>
        </div>

        <FilesFileTree
          v-else
          ref="treeRef"
          :rows="rows"
          :selected="vs.selected"
          :menu-for="menuRow?.path ?? ''"
          @toggle="toggle"
          @open="onTreeOpen"
          @menu="onRowMenu"
        />
      </div>
    </div>

    <PaneMenu v-model:open="menuOpen">
      <div
        v-if="menuAt"
        role="menu"
        :aria-label="tt('Actions for {0}', [menuRow?.name])"
        class="absolute z-30 menu-panel w-[220px]"
        :style="{ left: `${menuAt.x}px`, top: `${menuAt.y}px` }"
      >
        <template
          v-for="a in actions"
          :key="a.label"
        >
          <div
            v-if="a.sep && a !== actions[0]"
            class="my-1 h-px bg-line-strong"
          />
          <PaneMenuItem @click="runAction(a)">
            {{ a.label }}
          </PaneMenuItem>
        </template>
      </div>
    </PaneMenu>

    <PaneMenu v-model:open="settingsOpen">
      <div
        role="menu"
        :aria-label="tt('Files settings')"
        class="absolute top-[46px] right-[74px] z-30 menu-panel w-[230px]"
      >
        <PaneMenuItem
          role="menuitemcheckbox"
          :checked="settings.tree"
          reserve
          @click="settings.tree = !settings.tree"
        >
          {{ tt('Show file tree') }}
        </PaneMenuItem>
        <PaneMenuItem
          role="menuitemcheckbox"
          :checked="settings.showIgnored"
          reserve
          @click="settings.showIgnored = !settings.showIgnored"
        >
          {{ tt('Show ignored files') }}
        </PaneMenuItem>
        <div class="my-1 h-px bg-line-strong" />
        <PaneMenuItem
          role="menuitemcheckbox"
          :checked="settings.wrap"
          reserve
          @click="settings.wrap = !settings.wrap"
        >
          {{ tt('Word wrap') }}
        </PaneMenuItem>
        <div class="my-1 h-px bg-line-strong" />
        <div class="px-[11px] pt-1 pb-0.5 text-[11px] text-muted">
          {{ tt('Tab size') }}
        </div>
        <PaneMenuItem
          v-for="n in TAB_SIZES"
          :key="n"
          role="menuitemradio"
          :checked="settings.tabSize === n"
          :active="settings.tabSize === n"
          reserve
          @click="settings.tabSize = n"
        >
          {{ n }}
        </PaneMenuItem>
      </div>
    </PaneMenu>
  </section>
</template>
