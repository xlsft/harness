<script setup lang="ts">
import { computed, ref } from 'vue'
import { useCopyText } from '~/composables/platform/useCopyText'
import { diff, type DiffGroup } from '~/lib/files/diff'
import type { PatchHunk } from '~/utils/tools'
import { isDesktop, openWithDefaultApp, revealInFolder } from '~~/modules/platform/desktop'

const props = defineProps<{
  group: DiffGroup
  hunks: PatchHunk[]
  cwd: string
  viewed: boolean
  collapsed: boolean
}>()
const emit = defineEmits<{ toggle: [], viewed: [] }>()

const copyText = useCopyText()
const { openPane } = usePanes()
const desktop = isDesktop()
const filesOpen = useState<string>('files-open-path', () => '')
const attach = useState<string[]>('composer-attach', () => [])
const menu = ref<{ open?: boolean, copy?: boolean }>({})

function openFile() {
  menu.value = {}
  filesOpen.value = props.group.path
  openPane('files')
}

function attachFile() {
  menu.value = {}
  attach.value = [...attach.value, relative.value]
}

function toggleViewed() {
  menu.value = {}
  emit('viewed')
}

function copy(text: string) {
  menu.value = {}
  return copyText(text)
}

function openDesktop(action: 'open' | 'reveal') {
  if (!desktop) return
  menu.value = {}
  const run = action === 'open' ? openWithDefaultApp : revealInFolder
  return run(props.group.path)
}

const relative = computed<string>(() => diff.relative(props.group.path, props.cwd))
const viewedAction = computed<string>(() => props.viewed ? tt('Mark as not viewed') : tt('Mark as viewed'))
const statusColor = computed<string>(() => {
  if (props.group.kind === 'A') return 'text-ok'
  if (props.group.kind === 'D') return 'text-bad'
  return 'text-warn'
})
</script>

<template>
  <div class="sticky top-0 z-10 flex items-center gap-2 border-b border-default bg-surface py-[3px] pr-1.5 pl-2 text-[12px] text-toned">
    <button
      type="button"
      class="flex min-w-0 flex-1 items-center gap-2 text-left"
      :title="group.oldPath ? `${group.oldPath} → ${group.path}` : group.path"
      :aria-expanded="!collapsed"
      @click="emit('toggle')"
    >
      <UiIcon
        name="down"
        :size="12"
        class="shrink-0 text-muted transition-transform"
        :class="collapsed && '-rotate-90'"
      />
      <span
        class="w-3 shrink-0"
        :class="statusColor"
      >{{ group.kind }}</span>
      <span
        class="min-w-0 flex-1 truncate"
        :class="viewed && 'text-muted'"
      >{{ group.label }}</span>
      <span class="text-ok">+{{ group.stats.add }}</span><span class="text-bad">−{{ group.stats.del }}</span>
    </button>
    <div class="flex items-center">
      <UiIconButton
        icon="check"
        :label="viewedAction"
        :size="26"
        :icon-size="13"
        :pressed="viewed"
        :class="viewed && 'text-accent'"
        @click="toggleViewed"
      />
      <UiIconButton
        icon="arrow-up-right"
        :label="tt('Open file')"
        :size="26"
        :icon-size="13"
        @click="openFile"
      />
      <UiMenu
        v-model:open="menu.open"
        :label="tt('File actions')"
        size="lg"
      >
        <template #trigger>
          <UiIconButton
            icon="more"
            :label="tt('File actions')"
            :size="26"
            :icon-size="13"
            :pressed="menu.open"
          />
        </template>
        <UiMenuItem @click="attachFile">
          {{ tt('Attach as context') }}
        </UiMenuItem>
        <UiMenu
          v-model:open="menu.copy"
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
          <UiMenuItem @click="copy(relative)">
            {{ tt('Relative path') }}
          </UiMenuItem>
          <UiMenuItem @click="copy(group.path)">
            {{ tt('Absolute path') }}
          </UiMenuItem>
          <UiMenuItem @click="copy(diff.format(group.label, hunks))">
            {{ tt('Diff') }}
          </UiMenuItem>
        </UiMenu>
        <div class="my-1 h-px bg-line-strong" />
        <UiMenuItem @click="openFile">
          {{ tt('Show whole file') }}
        </UiMenuItem>
        <UiMenuItem @click="toggleViewed">
          {{ viewedAction }}
        </UiMenuItem>
        <div class="my-1 h-px bg-line-strong" />
        <UiMenuItem @click="openFile">
          {{ tt('Open file') }}
        </UiMenuItem>
        <UiMenuItem
          :disabled="!desktop"
          :value="desktop ? '' : 'desktop'"
          @click="openDesktop('open')"
        >
          {{ tt('Open in default app') }}
        </UiMenuItem>
        <UiMenuItem
          :disabled="!desktop"
          :value="desktop ? '' : 'desktop'"
          @click="openDesktop('reveal')"
        >
          {{ tt('Show in Finder') }}
        </UiMenuItem>
      </UiMenu>
    </div>
  </div>
</template>
