<script setup lang="ts">
import AppSidebarNav from './SidebarNav.vue'
import AppSidebarFrame from './SidebarFrame.vue'
import { useSidebarActions } from '~/composables/navigation/useSidebarActions'
import { useSidebarSections } from '~/composables/session/useSidebarSections'
import type { SessionState } from '~/lib/session/types'
import { sessionMark } from '~/lib/session/statusMark'
import type { HistoryGrouping } from '~/lib/session/tree'
import type { IconName } from '~~/modules/ui/utils/icons'

const store = useSessionStore()
const {
  actions, history, editor, choosing, row, selected, moreOpen, collapsed, open, desktop,
  onSettings, projects, links, resolveProject, refreshProjects
} = useSidebarActions()
const update = useAppUpdate()
const searchKeys = /mac/i.test(navigator.platform) ? 'meta+f' : /win/i.test(navigator.platform) ? 'Win+F' : 'Super+F'
const { grouping, sections, toggleGroup, toggleFold, togglePinGroup, showMore, drag, groupDrag } = useSidebarSections(
  () => store.sessionList,
  () => JSON.stringify([store.account.server, store.userEmail]),
  () => ({ projects: projects.value, links: links.value })
)
const { marker, moving } = drag
const { marker: groupMarker, moving: movingGroup } = groupDrag
const GROUPING_OPTIONS: { value: HistoryGrouping, label: string, icon: IconName }[] = [
  { value: 'directory', label: tt('Directory'), icon: 'folder' },
  { value: 'project', label: tt('Project'), icon: 'box' },
  { value: 'none', label: tt('None'), icon: 'list' }
]

// Both the column and the overlay render the same editor. Focus only the visible copy.
const vSelectTitle = {
  mounted(input: HTMLInputElement) {
    if (input.offsetParent) input.select()
  }
}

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
</script>

<template>
  <AppSidebarFrame
    v-model:collapsed="collapsed"
    v-model:open="open"
    :desktop="desktop"
    :history="history"
    :search-keys="searchKeys"
    @search="actions.search"
    @toggle="actions.toggle"
  >
    <AppSidebarNav
      v-model:open="moreOpen"
      @create="actions.create()"
      @navigate="actions.navigate"
    />

    <div
      data-history
      class="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-[5px] py-[11px]"
    >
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
      <button
        v-if="grouping === 'project'"
        type="button"
        class="nav-row -mt-3 -mb-2 px-[9px] text-muted hover:bg-hover hover:text-strong"
        @click="editor = {}"
      >
        <UiIcon
          name="folder"
          :size="13"
        />{{ tt('Create project') }}
      </button>
      <section
        v-for="g in sections"
        :key="g.key"
        :data-history-group="'pin' in g || !g.name ? undefined : g.key"
        class="relative flex flex-col"
        :class="movingGroup === g.key && 'opacity-50'"
      >
        <span
          v-if="groupMarker?.id === g.key"
          aria-hidden="true"
          class="pointer-events-none absolute inset-x-0 h-0.5 bg-accent"
          :class="groupMarker.after ? '-bottom-1' : '-top-1'"
        />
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
            class="flex min-w-0 flex-1 items-center gap-1 text-left select-none hover:text-strong"
            :class="movingGroup === g.key ? 'cursor-grabbing!' : 'cursor-grab!'"
            draggable="false"
            @dragstart.prevent
            @pointerdown="groupDrag.start($event, g.key)"
            @pointermove="groupDrag.move"
            @pointerup="groupDrag.drop"
            @lostpointercapture="groupDrag.end"
            @pointercancel="groupDrag.end"
            @click.capture="groupDrag.click"
            @contextmenu.stop.prevent="actions.setMenu('group', g.key, true)"
            @click="toggleGroup(g.key)"
          >
            <UiIcon
              :name="g.closed ? 'right' : 'down'"
              :size="11"
              class="shrink-0"
            />
            <span class="truncate text-[12px]">{{ g.name }}</span>
            <span
              v-if="g.cwd && resolveProject(g.cwd)?.local?.ticker"
              class="shrink-0 text-[10.5px] text-muted"
            >{{ resolveProject(g.cwd)!.local!.ticker }}</span>
          </button>
          <div
            v-if="!('pin' in g)"
            class="size-5 shrink-0"
          >
            <SessionGroupMenu
              :key="selected"
              :name="g.name"
              :terminal="!!selected && !!store.current && !store.current.meta.remote"
              :folder="g.cwd"
              :pinned="g.pinned"
              :project-mode="grouping === 'project'"
              :registered="!!g.project"
              :projects="projects"
              :links="links"
              :open="row.menu?.group === g.key"
              @create="actions.create(g.cwd)"
              @edit="editor = { project: g.project, seed: g.cwd }"
              @update:open="actions.setMenu('group', g.key, $event)"
              @toggle-pin="togglePinGroup(g.key)"
              @bind="actions.bindFolder(g.cwd, $event)"
            />
          </div>
          <UiMenu
            v-if="!('pin' in g) && g.folders.length > 1"
            :open="choosing === g.key"
            :label="tt('Choose folder')"
            side="right"
            @update:open="choosing = $event ? g.key : ''"
          >
            <template #trigger>
              <button
                type="button"
                class="flex size-5 shrink-0 items-center justify-center text-muted hover:bg-hover hover:text-strong"
                :aria-label="tt('New session in {0}', [g.name])"
              >
                <UiIcon
                  name="plus"
                  :size="13"
                />
              </button>
            </template>
            <UiMenuItem
              v-for="path in g.folders"
              :key="path"
              icon="folder"
              @click="choosing = ''; actions.create(path)"
            >
              <span
                class="truncate"
                :title="path"
              >{{ path }}</span>
            </UiMenuItem>
          </UiMenu>
          <button
            v-else-if="g.cwd || g.chats"
            type="button"
            :aria-label="g.chats ? tt('New session without a folder') : tt('New session in {0}', [g.name])"
            :title="g.chats ? tt('New session without a folder') : tt('New session in {0}', [g.cwd])"
            class="flex size-5 shrink-0 items-center justify-center text-muted hover:bg-hover hover:text-strong"
            @click="actions.create(g.cwd)"
          >
            <UiIcon
              name="plus"
              :size="13"
            />
          </button>
        </div>
        <template
          v-for="{ session: s, depth, children, collapsed: isFolded } in g.rows"
          :key="s.meta.id"
        >
          <input
            v-if="row.rename && row.rename.id === s.meta.id"
            v-model="row.rename.title"
            v-select-title
            data-rename
            :aria-label="tt('Session title')"
            class="mx-[2px] h-7 border border-accent bg-default px-[7px] text-[12.5px] text-strong outline-none"
            :style="depth ? { marginLeft: `${2 + depth * STEP}px` } : undefined"
            @keydown.enter.prevent="actions.finishRename(true)"
            @keydown.esc.prevent="actions.finishRename(false)"
            @blur="actions.finishRename(true)"
          >
          <a
            v-else
            href="#"
            class="group/row nav-row relative pr-[9px] select-none [contain-intrinsic-size:auto_28px] [content-visibility:auto] hover:bg-hover"
            :class="[s.meta.id === selected ? 'nav-row-current' : '', row.menu?.session === s.meta.id ? 'bg-hover' : '', moving === s.meta.id && 'cursor-grabbing! opacity-50']"
            :style="indent(depth)"
            :data-depth="depth"
            :data-chat="s.meta.id"
            draggable="false"
            @dragstart.prevent
            @pointerdown="drag.start($event, s.meta.id)"
            @pointermove="drag.move"
            @pointerup="drag.drop"
            @lostpointercapture="drag.end"
            @pointercancel="drag.end"
            @click.capture="drag.click"
            @click.prevent="actions.select(s.meta.id)"
            @contextmenu.stop.prevent="actions.setMenu('session', s.meta.id, true)"
            @dblclick.prevent="actions.startRename(s.meta)"
          >
            <span
              v-if="marker?.id === s.meta.id"
              aria-hidden="true"
              class="pointer-events-none absolute inset-x-0 h-0.5 bg-accent"
              :class="marker.after ? 'bottom-0' : 'top-0'"
            />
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
              v-if="s.meta.remote && row.menu?.session !== s.meta.id"
              :title="deviceTitle(s)"
              class="max-w-[84px] shrink-0 truncate text-[10.5px] text-muted group-hover/row:hidden"
              :class="s.meta.deviceOnline === false && 'opacity-60'"
            >{{ s.meta.deviceName || 'remote' }}</span>
            <SessionMenu
              :session="s"
              :sub="depth > 0"
              :children="row.menu?.session === s.meta.id ? store.childrenOf(s.meta.id).length : 0"
              :open="row.menu?.session === s.meta.id"
              @update:open="actions.setMenu('session', s.meta.id, $event)"
              @rename="actions.startRename(s.meta)"
            />
            <template v-if="row.menu?.session !== s.meta.id">
              <span
                v-if="s.meta.unread"
                class="mr-1 size-1.5 shrink-0 rounded-full bg-accent group-hover/row:hidden"
              />
              <template v-else-if="sessionMark(s)">
                <span
                  v-if="sessionMark(s)!.loader"
                  role="img"
                  :aria-label="sessionMark(s)!.label"
                  :title="sessionMark(s)!.label"
                  class="mr-1 flex shrink-0 group-hover/row:hidden"
                  :class="sessionMark(s)!.cls"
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
                  :class="sessionMark(s)!.cls"
                >{{ sessionMark(s)!.text }}</span>
              </template>
            </template>
          </a>
        </template>
        <a
          v-if="g.more"
          href="#"
          class="nav-row px-[9px] hover:bg-hover text-[11px] text-muted"
          @click.prevent="showMore(g.key)"
        >{{ tt('Show more') }}</a>
      </section>
    </div>
    <button
      v-if="update.phase.value !== 'idle'"
      type="button"
      class="flex h-8 shrink-0 items-center gap-2 border-t border-default px-3.5 text-left text-[11.5px] text-muted hover:bg-hover hover:text-strong"
      @click="actions.settings('about')"
    >
      <span class="size-1.5 shrink-0 bg-accent" />
      <span class="truncate">{{ tt('{0} · v{1}', [update.phase.value === 'installed' ? tt('Restart to update') : tt('Update available'), update.version.value]) }}</span>
    </button>

    <template #footer>
      <AccountMenu @navigate="actions.close" />
      <span class="flex-1" />
      <AccountServer />
      <UiIconButton
        icon="settings"
        :label="tt('Settings')"
        kbd="meta+,"
        :pressed="onSettings"
        @click="actions.settings()"
      />
    </template>
  </AppSidebarFrame>
  <UiModal
    v-if="editor"
    open
    appear
    data-settings-controls
    class="max-h-full w-[min(480px,100%)] overflow-hidden bg-default"
    :label="editor.project ? tt('Manage folders') : tt('Create project')"
    @dismiss="editor = undefined"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ editor.project ? tt('Manage folders') : tt('Create project') }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="editor = undefined"
      />
    </header>
    <Suspense>
      <IssuesProjectForm
        v-bind="editor"
        compact
        :refresh="refreshProjects"
        @close="editor = undefined"
        @created="editor = undefined"
        @changed="editor = undefined"
      />
      <template #fallback>
        <div class="dialog-body flex justify-center">
          <UiLoader variant="inline" />
        </div>
      </template>
    </Suspense>
  </UiModal>
</template>
