<script setup lang="ts">
import type { PanelControls, UiTab } from '~~/modules/ui/types'
import { useFileActions } from '~/composables/files/useFileActions'
import { useFileNavigation } from '~/composables/files/useFileNavigation'
import { useFileWorkspace } from '~/composables/files/useFileWorkspace'
import { useWorkingFolder } from '~/composables/session/useWorkingFolder'
import { Virtualizer } from 'virtua/vue'
import type { SessionState } from '~/lib/session/types'
import { baseName, relativePath } from '~/lib/files/tree'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()

const { show, target: showTarget } = useShow()
const workspace = useFileWorkspace(() => props.session)
const cwd = () => props.session.meta.cwd
const {
  menu, open: menuOpen, actions, desktop, openWithDefaultApp, openRow, openTab, copyPath, run
} = useFileActions(workspace, cwd, show)

const {
  remote, settings, vs, roots, rootsError, rows, reading, readErrors, selectedContent,
  source, canToggleSource, query, searching, hits, refresh, toggle, selectTab, closeTab, pinTab
} = workspace

const treeRef = useTemplateRef<{ reveal: (path: string) => void }>('treeRef')
const { highlight, openHit, openRow: onTreeOpen } = useFileNavigation(workspace, cwd, showTarget, treeRef)

const { browsing, changeDisabled, pick, choose } = useWorkingFolder(() => props.session.meta)

const folderGone = computed<boolean>(() => !!roots.value.find(r => r.path === cwd())?.missing)
// The breadcrumb: the root's name, then the path inside it.
const crumbs = computed(() => vs.value.selected ? relativePath(vs.value.selected, roots.value).split('/') : [])

const TAB_SIZES = [2, 4, 8]

const remoteText = computed(() => {
  const device = props.session.meta.deviceName || 'another machine'
  return `This session runs on ${device}. Its files can only be browsed on that machine.`
})

const workspaceTabs = computed<UiTab<string>[]>(() => vs.value.tabs.map(item => ({
  value: item.path,
  title: item.path,
  label: baseName(item.path),
  preview: !item.pinned
})))
function closeGroup(path: string, group: 'others' | 'right') {
  const index = vs.value.tabs.findIndex(tab => tab.path === path)
  menuOpen.value = false
  if (index < 0) return
  const targets = vs.value.tabs.filter((_, i) => group === 'right' ? i > index : i !== index)
  for (const tab of targets) closeTab(tab.path)
}

function openTabMenu(entry: UiTab<string>, event: MouseEvent) {
  const path = entry.value
  const index = vs.value.tabs.findIndex(tab => tab.path === path)
  if (index < 0) return
  openTab(path, event)
  if (menu.value) menu.value.tab = true
  event.stopPropagation()
}
</script>

<template>
  <UiPanel
    :label="tt('Files')"
    :menu-label="tt('Files settings')"
    :controls="controls"
    :close-label="tt('Close files')"
    :title="tt('Files')"
    :refresh="{ label: tt('Refresh'), disabled: remote }"
    @refresh="refresh"
  >
    <template #tabs>
      <UiTabs
        :model-value="vs.selected"
        :label="tt('Open files')"
        :tabs="workspaceTabs"
        variant="workspace"
        @update:model-value="selectTab"
        @close="closeTab"
        @double-click="entry => pinTab(entry.value)"
        @context="openTabMenu"
      />
    </template>
    <template #actions>
      <UiIconButton
        :size="30"
        icon="list"
        :label="tt('Toggle file tree')"
        :pressed="settings.tree"
        :aria-pressed="settings.tree"
        @click="settings.tree = !settings.tree"
      />
    </template>
    <template #menu>
      <UiMenuItem
        role="menuitemcheckbox"
        :checked="settings.tree"
        reserve
        @click="settings.tree = !settings.tree"
      >
        {{ tt('Show file tree') }}
      </UiMenuItem>
      <UiMenuItem
        role="menuitemcheckbox"
        :checked="settings.showIgnored"
        reserve
        @click="settings.showIgnored = !settings.showIgnored"
      >
        {{ tt('Show ignored files') }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line-strong" />
      <UiMenuItem
        role="menuitemcheckbox"
        :checked="settings.wrap"
        reserve
        @click="settings.wrap = !settings.wrap"
      >
        {{ tt('Word wrap') }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line-strong" />
      <div class="px-[11px] pt-1 pb-0.5 text-[11px] text-muted">
        {{ tt('Tab size') }}
      </div>
      <UiMenuItem
        v-for="n in TAB_SIZES"
        :key="n"
        role="menuitemradio"
        :checked="settings.tabSize === n"
        :active="settings.tabSize === n"
        reserve
        @click="settings.tabSize = n"
      >
        {{ n }}
      </UiMenuItem>
    </template>

    <UiEmpty
      v-if="remote"
      variant="panel"
      icon="monitor"
      :title="tt('Files are on another machine')"
      :description="remoteText"
    />

    <div
      v-else
      class="@container flex min-h-0 flex-1"
    >
      <div
        class="flex min-w-0 flex-1 flex-col"
        :class="settings.tree && !vs.selected && '@max-md:hidden'"
      >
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
          <UiIconButton
            v-if="canToggleSource"
            icon="code"
            :size="26"
            :icon-size="14"
            variant="outline"
            :label="source ? tt('Show preview') : tt('Show source')"
            :pressed="source"
            @click="source = !source"
          />
          <UiIconButton
            v-if="vs.selected"
            icon="more"
            :size="26"
            :icon-size="14"
            :label="tt('File actions')"
            :tooltip="tt('Actions')"
            @click="openTab(vs.selected, $event)"
          />
        </div>

        <FilesFileViewer
          v-model:source="source"
          :path="vs.selected"
          :content="selectedContent"
          :loading="!!reading[vs.selected]"
          :error="readErrors[vs.selected] ?? ''"
          :wrap="settings.wrap"
          :tab-size="settings.tabSize"
          :lines="highlight.lines"
          :scroll-request="highlight.scroll"
          :desktop="desktop"
          @copy-path="copyPath(vs.selected)"
          @open-app="openWithDefaultApp(vs.selected)"
        />
      </div>

      <div
        v-if="settings.tree"
        class="flex min-h-0 w-65 shrink-0 flex-col border-l border-line"
        :class="vs.selected ? 'max-w-1/2' : '@max-md:w-full @max-md:border-l-0'"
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
          <span class="break-all text-muted select-all">{{ session.meta.cwd }}</span>
          <UiButton
            size="md"
            :disabled="changeDisabled"
            @click="pick('change')"
          >
            {{ tt('Switch to another folder') }}
          </UiButton>
          <EnvironmentDirectoryPicker
            v-model:open="browsing"
            start=""
            @pick="choose"
          />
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
          :menu-for="menu?.row.path ?? ''"
          @toggle="toggle"
          @open="onTreeOpen"
          @menu="openRow"
        />
      </div>
    </div>

    <UiMenu
      v-if="menu"
      v-model:open="menuOpen"
      :label="tt('Actions for {0}', [menu.row.name])"
      :point="menu.point"
      align="start"
    >
      <template v-if="menu.tab">
        <UiMenuItem
          v-if="vs.tabs.some(tab => tab.path === menu?.row.path && !tab.pinned)"
          icon="pin"
          @click="pinTab(menu.row.path); menuOpen = false"
        >
          {{ tt('Pin') }}
        </UiMenuItem>
        <UiMenuItem
          v-if="vs.tabs.length > 1"
          icon="close"
          @click="closeGroup(menu.row.path, 'others')"
        >
          {{ tt('Close other tabs') }}
        </UiMenuItem>
        <UiMenuItem
          v-if="vs.tabs.at(-1)?.path !== menu.row.path"
          icon="close"
          @click="closeGroup(menu.row.path, 'right')"
        >
          {{ tt('Close tabs to the right') }}
        </UiMenuItem>
        <UiMenuItem
          icon="close"
          @click="closeTab(menu.row.path); menuOpen = false"
        >
          {{ tt('Close tab') }}
        </UiMenuItem>
        <div class="my-1 h-px bg-line-strong" />
      </template>
      <template
        v-for="a in actions"
        :key="a.label"
      >
        <div
          v-if="a.sep && a !== actions[0]"
          class="my-1 h-px bg-line-strong"
        />
        <UiMenuItem @click="run(a)">
          {{ a.label }}
        </UiMenuItem>
      </template>
    </UiMenu>
  </UiPanel>
</template>
