<script setup lang="ts">
// Sessions sidebar (Main.dc.html): window row, wordmark, primary nav, sessions grouped by project (sessions
// without a folder under Chats, first), account footer.
// Sub-sessions (forks) are listed under their parent with an └ connector; a parent row folds them (▾/▸).
import { isDesktop } from '~~/modules/platform/desktop'
import type { FolderProject, Project } from '~/lib/issues/types'
import type { SessionState } from '~/lib/session/types'
import { sessionMark } from '~/lib/session/statusMark'
import { groupSessions, limitTree, sessionTree, type HistoryGrouping } from '~/lib/session/tree'
import type { IconName } from '~~/modules/ui/utils/icons'

const store = useSessionStore()
const issues = useIssuesStore()
const route = useRoute()
const collapsed = useState('sidebar-collapsed', () => false)
const open = useState('sidebar-open', () => false)
const expanded = ref<Record<string, boolean>>({})
const GROUPING_KEY = 'harness.historyGrouping.v1'
const grouping = ref<HistoryGrouping>('directory')
if (import.meta.client) {
  const saved = localStorage.getItem(GROUPING_KEY)
  if (saved === 'directory' || saved === 'project' || saved === 'none') grouping.value = saved
}
watch(grouping, v => localStorage.setItem(GROUPING_KEY, v))
const GROUPING_OPTIONS: { value: HistoryGrouping, label: string, icon: IconName }[] = [
  { value: 'directory', label: tt('Directory'), icon: 'folder' },
  { value: 'project', label: tt('Project'), icon: 'box' },
  { value: 'none', label: tt('None'), icon: 'list' }
]

// Group headers fold like a parent row's ▾/▸ (keyed by group key; the flat list has no headers).
const closedGroups = useState<Record<string, boolean>>('sidebar-closed-groups', () => ({}))
function toggleGroup(key: string) {
  closedGroups.value = { ...closedGroups.value, [key]: !closedGroups.value[key] }
}

// Pinned groups stay above the rest. Keys are per grouping mode (a directory pins its path, a project its name).
const PINNED_GROUPS_KEY = 'harness.pinnedGroups.v1'
const pinnedGroups = ref<string[]>([])
if (import.meta.client) {
  try {
    const saved = JSON.parse(localStorage.getItem(PINNED_GROUPS_KEY) || '[]')
    if (Array.isArray(saved)) pinnedGroups.value = saved.filter(k => typeof k === 'string')
  } catch { /* a malformed entry just starts empty */ }
}
watch(pinnedGroups, v => localStorage.setItem(PINNED_GROUPS_KEY, JSON.stringify(v)))
const groupPinned = (key: string) => pinnedGroups.value.includes(key)
function togglePinGroup(key: string) {
  pinnedGroups.value = groupPinned(key) ? pinnedGroups.value.filter(k => k !== key) : [...pinnedGroups.value, key]
}

// Folder → issues project links of this device: the ticker's badge and the link menu on a group header.
const issueProjects = ref<Project[]>([])
const folderLinks = ref<FolderProject[]>([])
async function loadIssueLinks() {
  if (!issues.connection) return
  try {
    [issueProjects.value, folderLinks.value] = await Promise.all([issues.listProjects(), issues.listFolderLinks()])
  } catch { /* no server, no links */ }
}
watch(() => issues.connection, loadIssueLinks, { immediate: true })

// The project a folder resolves to; the device walks up from the cwd, so a binding of a parent folder counts.
function linkedProjectOf(cwd: string): Project | undefined {
  let best: FolderProject | undefined
  for (const l of folderLinks.value) {
    if (cwd === l.folder || cwd.startsWith(l.folder + '/')) {
      if (!best || l.folder.length > best.folder.length) best = l
    }
  }
  return issueProjects.value.find(p => p.id === best?.projectId)
}

const groupMenuFor = ref('')
const toast = useToast()
async function bindFolder(cwd: string, projectId: string) {
  if (!issues.connection) return
  try {
    await issues.setFolderLink(cwd, projectId)
    folderLinks.value = await issues.listFolderLinks()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    toast.add({ title: tt('Could not link the folder'), description: msg.replace(/^\[\w+\]\s*/, ''), color: 'error' })
  }
}

const VISIBLE = 5

// Parents whose sub-sessions are folded (the ▸ on their row).
const folded = useState<Record<string, boolean>>('sidebar-folded', () => ({}))
function toggleFold(id: string) {
  folded.value = { ...folded.value, [id]: !folded.value[id] }
}

const pinned = computed(() => store.sessionList.filter(s => s.meta.pinned))
const pinnedRows = computed(() => sessionTree(pinned.value, folded.value))

const groups = computed(() => groupSessions(store.sessionList.filter(s => !s.meta.pinned), grouping.value).map(({ key, name, chats, sessions }) => {
  // Folder for "+": the latest local session's, or its main checkout when it ran in a worktree (sessions of
  // other machines name folders over there; a group of only those has no "+"). Chats' "+" starts without one.
  const local = chats ? undefined : sessions.find(s => !s.meta.remote)
  // Sub-sessions follow their parent; the limit counts top-level rows.
  const tree = sessionTree(sessions, folded.value)
  const shown = expanded.value[key] ? { rows: tree, more: false } : limitTree(tree, VISIBLE)
  const closed = !!closedGroups.value[key]
  return {
    key,
    name,
    chats,
    cwd: local ? (grouping.value === 'directory' ? local.meta.cwd : local.meta.worktree?.repositoryPath || local.meta.cwd) : '',
    rows: closed ? [] : shown.rows,
    more: !closed && shown.more,
    closed
  }
}))

// Sections in order: Pinned sessions (when any), then pinned groups, then Chats (sessions without a folder) and
// the folder groups.
const sections = computed(() => [
  ...(pinned.value.length ? [{ key: '\0pinned', name: 'Pinned', chats: false, cwd: '', rows: pinnedRows.value, more: false, closed: false, pin: true }] : []),
  ...groups.value.filter(g => groupPinned(g.key)),
  ...groups.value.filter(g => !groupPinned(g.key))
])

// Indent of a row's title: one step per level under the top-level row.
// A sub-session's title starts past its parent's (whose fold chevron pushes it 22px right); the └ connector
// starts under the parent's chevron.
const STEP = 26
const indent = (depth: number) => ({ paddingLeft: `${9 + depth * STEP}px` })
const connector = (depth: number) => ({ left: `${12 + (depth - 1) * STEP}px`, width: `${STEP - 8}px` })

// Tooltip of a remote session's device badge.
function deviceTitle(s: SessionState) {
  const where = `Runs on ${s.meta.deviceName || 'another machine'}`
  if (s.meta.remoteControllable) return `${where} · online, remote control available`
  if (s.meta.deviceOnline === true) return `${where} · online, not open there`
  if (s.meta.deviceOnline === false) return `${where} · offline`
  return where
}

const onArtifacts = computed(() => route.path.startsWith('/artifacts'))
const settings = useSettingsModal()
const searchOpen = useState('search-open', () => false)
const onSettings = settings.isOpen
// A page other than the session view is open (or the new-session screen): no session row is current.
const onExtensions = computed(() => route.path.startsWith('/extensions'))
const onScheduled = computed(() => route.path.startsWith('/scheduled'))
const onPage = computed(() => onArtifacts.value || onExtensions.value || onScheduled.value || route.path.startsWith('/inbox') || route.path.startsWith('/knowledge') || route.path.startsWith('/issues') || !!route.query.new)

const mark = sessionMark

// The session whose menu is open (the "…" or a right click) and the one being renamed in place.
const menuFor = ref('')
const renaming = ref('')
const draft = ref('')
function startRename(s: SessionState) {
  draft.value = s.meta.title
  renaming.value = s.meta.id
  nextTick(() => (document.querySelector('[data-rename]') as HTMLInputElement | null)?.select())
}
function finishRename(save: boolean) {
  if (save && renaming.value) store.quietly(store.rename(renaming.value, draft.value))
  renaming.value = ''
}

function openSession(id: string) {
  store.open(id)
  open.value = false
  if (route.path !== '/' || route.query.new) navigateTo({ path: '/' })
}

// The new-session screen; `cwd` preselects a folder (the "+" next to a group).
function newSession(cwd?: string) {
  open.value = false
  navigateTo({ path: '/', query: { new: '1', ...(cwd ? { cwd } : {}) } })
}

const desktop = isDesktop()
const update = useAppUpdate()

// Footer: the account menu (AccountMenu) and the settings button.

const NuxtLink = resolveComponent('NuxtLink')

// `soon`: not built yet; the row shows a badge and does nothing.
const nav = [
  { label: tt('Artifacts'), icon: 'copy' as const, to: '/artifacts', beta: true },
  { label: tt('Scheduled'), icon: 'clock' as const, to: '/scheduled', beta: false },
  { label: tt('Extensions'), icon: 'sliders' as const, to: '/extensions', beta: false }
]
// Under More, a dropdown: pages people open less often. The row reads as current while one of them is open.
const more = [
  { label: tt('Inbox'), icon: 'chat' as const, to: '/inbox' },
  { label: tt('Issues'), icon: 'tasks' as const, to: '/issues' },
  { label: tt('Knowledge'), icon: 'page' as const, to: '/knowledge' }
]
const isCurrent = (to?: string) => !!to && route.path.startsWith(to)
const moreOpen = ref(false)
const moreCurrent = computed(() => more.find(i => isCurrent(i.to)))
function openMore(to: string) {
  moreOpen.value = false
  open.value = false
  void navigateTo(to)
}
</script>

<template>
  <UDashboardSidebar
    id="sessions"
    v-model:collapsed="collapsed"
    v-model:open="open"
    collapsible
    resizable
    :collapsed-size="0"
    :default-size="240"
    :min-size="0"
    :max-size="440"
    :toggle="false"
    :ui="{
      // The desktop app keeps the column at any window width (half a screen is still a desktop); a narrow browser
      // tab gets the slide-over menu instead, without Nuxt UI's empty header row (ours is the top row below).
      root: ['bg-default border-e border-(--ui-divider) min-w-0 data-[collapsed=true]:hidden', desktop && 'flex'],
      header: 'hidden',
      body: 'p-0 gap-0 overflow-hidden sm:px-0',
      footer: 'h-[46px] gap-[9px] border-t border-default py-0 pr-2.5 pl-3.5 sm:px-3.5',
      content: ['bg-default rounded-none max-w-[240px]', desktop && 'hidden'],
      overlay: desktop ? 'hidden' : '',
      // The border is the divider; the handle only widens the grab area and lights up while used.
      handle: 'relative z-10 -ml-px w-px bg-transparent transition-colors hover:bg-primary data-[dragging=true]:bg-primary'
    }"
    :aria-label="tt('Sessions')"
  >
    <!-- Top row: drags the window in the desktop app, and leaves room for the macOS window buttons there. -->
    <div
      data-tauri-drag-region
      class="flex h-11 shrink-0 items-center gap-[7px] border-b border-default pr-3"
      :class="desktop ? 'pl-[92px]' : 'pl-3'"
    >
      <span
        data-tauri-drag-region
        class="flex-1 self-stretch"
      />
      <UiIconButton
        icon="sidebar"
        :label="tt('Toggle sidebar')"
        kbd="meta+b"
        @click="collapsed = !collapsed; open = false"
      />
    </div>

    <div class="flex flex-col border-b border-default px-[5px] py-1.5">
      <a
        href="#"
        class="nav-row px-[9px] hover:bg-hover text-strong"
        @click.prevent="newSession()"
      >
        <UiIcon name="plus" />{{ tt('New session') }}<span class="flex-1" /><UiKeys keys="meta+n" />
      </a>
      <a
        href="#"
        class="nav-row px-[9px] hover:bg-hover text-strong"
        @click.prevent="searchOpen = true; open = false"
      >
        <UiIcon name="search" />{{ tt('Search') }}<span class="flex-1" /><UiKeys keys="meta+k" />
      </a>
      <component
        :is="NuxtLink"
        v-for="item in nav"
        :key="item.label"
        :to="item.to"
        class="nav-row px-[9px] hover:bg-hover"
        :class="isCurrent(item.to) ? 'nav-row-current' : ''"
        :aria-current="isCurrent(item.to) ? 'page' : undefined"
      >
        <UiIcon :name="item.icon" />{{ item.label }}<span class="flex-1" /><span
          v-if="item.beta"
          class="rounded-chip border border-accent px-1 text-[10px] leading-[14px] text-accent"
        >{{ tt('Beta') }}</span>
      </component>
      <UPopover
        v-model:open="moreOpen"
        :content="{ side: 'right', align: 'start', sideOffset: 6 }"
      >
        <button
          type="button"
          class="nav-row px-[9px] text-left hover:bg-hover"
          :class="[moreCurrent ? 'nav-row-current' : '', moreOpen ? 'bg-hover' : '']"
          data-sidebar-more
        >
          <UiIcon name="more" />{{ tt('More') }}<span class="flex-1" /><UiIcon
            name="right"
            :size="11"
            class="text-muted"
          />
        </button>
        <template #content>
          <div
            role="menu"
            :aria-label="tt('More')"
            class="w-[200px] border border-accented bg-hover py-1 text-[12.5px]"
          >
            <PaneMenuItem
              v-for="item in more"
              :key="item.to"
              :icon="item.icon"
              :active="isCurrent(item.to)"
              :value="tt('Beta')"
              value-class="rounded-chip border border-accent px-1 text-[10px] leading-[14px] text-accent"
              @click="openMore(item.to)"
            >
              {{ item.label }}
            </PaneMenuItem>
          </div>
        </template>
      </UPopover>
    </div>

    <div class="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-[5px] py-[11px]">
      <div class="flex items-center gap-1 px-[9px] pb-1 text-muted">
        <span class="text-[12px] text-strong">{{ tt('Recent') }}</span>
        <span class="flex-1" />
        <button
          v-for="o in GROUPING_OPTIONS"
          :key="o.value"
          type="button"
          :aria-label="o.label"
          :aria-pressed="grouping === o.value"
          :title="o.label"
          class="flex size-5 shrink-0 items-center justify-center hover:bg-hover hover:text-strong"
          :class="grouping === o.value ? 'text-strong' : 'text-muted'"
          @click="grouping = o.value"
        >
          <UiIcon
            :name="o.icon"
            :size="13"
          />
        </button>
      </div>
      <section
        v-for="g in sections"
        :key="g.key"
        class="flex flex-col"
      >
        <div
          v-if="g.name"
          class="group/head flex items-center gap-1 px-[9px] pb-1 text-muted"
        >
          <template v-if="'pin' in g">
            <UiIcon
              name="pin"
              :size="11"
              class="shrink-0"
            />
            <span class="truncate text-[12px]">{{ g.name }}</span>
            <span class="flex-1" />
          </template>
          <button
            v-else
            type="button"
            :aria-expanded="!g.closed"
            :aria-label="g.closed ? tt('Show {0}', [g.name]) : tt('Hide {0}', [g.name])"
            class="flex min-w-0 flex-1 items-center gap-1 text-left hover:text-strong"
            @click="toggleGroup(g.key)"
          >
            <UiIcon
              :name="g.closed ? 'right' : 'down'"
              :size="11"
              class="shrink-0"
            />
            <span class="truncate text-[12px]">{{ g.name }}</span>
            <span
              v-if="g.cwd && linkedProjectOf(g.cwd)?.local?.ticker"
              class="shrink-0 text-[10.5px] text-muted"
            >{{ linkedProjectOf(g.cwd)!.local!.ticker }}</span>
          </button>
          <button
            v-if="g.cwd || g.chats"
            type="button"
            :aria-label="g.chats ? tt('New session without a folder') : tt('New session in {0}', [g.name])"
            :title="g.chats ? tt('New session without a folder') : tt('New session in {0}', [g.cwd])"
            class="flex size-5 shrink-0 items-center justify-center text-muted hover:bg-hover hover:text-strong"
            @click="newSession(g.cwd || undefined)"
          >
            <UiIcon
              name="plus"
              :size="13"
            />
          </button>
          <SessionGroupMenu
            v-if="!('pin' in g) && (g.cwd || g.chats)"
            :name="g.name"
            :folder="g.cwd"
            :pinned="groupPinned(g.key)"
            :projects="issueProjects"
            :links="folderLinks"
            :open="groupMenuFor === g.key"
            @update:open="groupMenuFor = $event ? g.key : ''"
            @toggle-pin="togglePinGroup(g.key)"
            @bind="bindFolder(g.cwd, $event)"
          />
        </div>
        <template
          v-for="{ session: s, depth, children, collapsed: isFolded } in g.rows"
          :key="s.meta.id"
        >
          <input
            v-if="renaming === s.meta.id"
            v-model="draft"
            data-rename
            :aria-label="tt('Session title')"
            class="mx-[2px] h-7 border border-accent bg-default px-[7px] text-[12.5px] text-strong outline-none"
            :style="depth ? { marginLeft: `${2 + depth * STEP}px` } : undefined"
            @keydown.enter.prevent="finishRename(true)"
            @keydown.esc.prevent="finishRename(false)"
            @blur="finishRename(true)"
          >
          <a
            v-else
            href="#"
            class="group/row nav-row relative pr-[9px] [contain-intrinsic-size:auto_28px] [content-visibility:auto] hover:bg-hover"
            :class="[!onPage && s.meta.id === store.currentId ? 'nav-row-current' : '', menuFor === s.meta.id ? 'bg-hover' : '']"
            :style="indent(depth)"
            :data-depth="depth"
            @click.prevent="openSession(s.meta.id)"
            @contextmenu.prevent="menuFor = s.meta.id"
            @dblclick.prevent="startRename(s)"
          >
            <!-- └ connector of a sub-session -->
            <span
              v-if="depth"
              aria-hidden="true"
              class="pointer-events-none absolute top-0 h-1/2 rounded-none border-b border-l border-line-strong"
              :style="connector(depth)"
            />
            <button
              v-if="children"
              type="button"
              :aria-label="isFolded ? tt('Show {0} sub-sessions', [children]) : tt('Hide {0} sub-sessions', [children])"
              :aria-expanded="!isFolded"
              class="-ml-[3px] flex size-4 shrink-0 items-center justify-center text-muted hover:text-strong"
              @click.stop.prevent="toggleFold(s.meta.id)"
            >
              <UiIcon
                :name="isFolded ? 'right' : 'down'"
                :size="11"
              />
            </button>
            <span
              class="truncate"
              :class="s.meta.unread && 'font-semibold text-strong'"
            >{{ s.meta.title }}</span>
            <span class="flex-1" />
            <span
              v-if="s.meta.remote && menuFor !== s.meta.id"
              :title="deviceTitle(s)"
              class="max-w-[84px] shrink-0 truncate text-[10.5px] text-muted group-hover/row:hidden"
              :class="s.meta.deviceOnline === false && 'opacity-60'"
            >{{ s.meta.deviceName || 'remote' }}</span>
            <SessionMenu
              :session="s"
              :sub="depth > 0"
              :children="menuFor === s.meta.id ? store.childrenOf(s.meta.id).length : 0"
              :open="menuFor === s.meta.id"
              @update:open="menuFor = $event ? s.meta.id : ''"
              @rename="startRename(s)"
            />
            <template v-if="menuFor !== s.meta.id">
              <span
                v-if="s.meta.unread"
                class="mr-1 size-1.5 shrink-0 rounded-full bg-accent group-hover/row:hidden"
              />
              <template v-else-if="mark(s)">
                <span
                  v-if="mark(s)!.loader"
                  role="img"
                  :aria-label="mark(s)!.label"
                  :title="mark(s)!.label"
                  class="mr-1 flex shrink-0 group-hover/row:hidden"
                  :class="mark(s)!.cls"
                >
                  <UiIcon
                    name="loading"
                    spin
                    :size="10"
                  />
                </span>
                <span
                  v-else
                  class="mr-1 text-[10.5px] group-hover/row:hidden"
                  :class="mark(s)!.cls"
                >{{ mark(s)!.text }}</span>
              </template>
            </template>
          </a>
        </template>
        <a
          v-if="g.more"
          href="#"
          class="nav-row px-[9px] hover:bg-hover text-[11px] text-muted"
          @click.prevent="expanded[g.key] = true"
        >{{ tt('Show more') }}</a>
      </section>
    </div>
    <button
      v-if="update.phase.value !== 'idle'"
      type="button"
      class="flex h-8 shrink-0 items-center gap-2 border-t border-default px-3.5 text-left text-[11.5px] text-muted hover:bg-hover hover:text-strong"
      @click="settings.open('about'); open = false"
    >
      <span class="size-1.5 shrink-0 bg-accent" />
      <span class="truncate">{{ tt('{0} · v{1}', [update.phase.value === 'installed' ? tt('Restart to update') : tt('Update available'), update.version.value]) }}</span>
    </button>

    <template #footer>
      <AccountMenu @navigate="open = false" />
      <span class="flex-1" />
      <UiIconButton
        icon="settings"
        :label="tt('Settings')"
        kbd="meta+,"
        :pressed="onSettings"
        @click="settings.open(); open = false"
      />
    </template>
  </UDashboardSidebar>
</template>
