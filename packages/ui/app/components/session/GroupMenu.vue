<script setup lang="ts">
import { useSidebarMenu } from '~/composables/session/useSidebarMenu'
import { resolveFolderLink } from '~/lib/issues/folder'
import type { FolderProject, Project } from '~/lib/issues/types'

const props = defineProps<{
  name: string
  // The folder the menu acts on; '' for Chats (sessions without a folder).
  folder: string
  pinned?: boolean
  projects: Project[]
  links: FolderProject[]
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ togglePin: [], bind: [projectId: string] }>()

const { run, folderActions } = useSidebarMenu(open, 'group', () => props.folder)
const linked = computed(() => resolveFolderLink(props.links, props.folder))
const linkedId = computed(() => linked.value?.projectId ?? '')
const linkedHere = computed(() => linked.value?.folder === props.folder)

const pick = (projectId: string) => run(() => emit('bind', projectId))
</script>

<template>
  <UiMenu
    v-model:open="open"
    :label="name"
    align="start"
  >
    <template #trigger>
      <button
        type="button"
        :aria-label="tt('More for {0}', [name])"
        class="flex size-5 shrink-0 items-center justify-center text-muted hover:bg-hover hover:text-strong"
        :class="open ? 'flex bg-hover text-strong' : 'hidden group-hover/head:flex'"
        @click.stop.prevent
      >
        <UiIcon
          name="more"
          :size="13"
        />
      </button>
    </template>
    <UiMenuItem
      icon="pin"
      @click="run(() => emit('togglePin'))"
    >
      {{ pinned ? tt('Unpin') : tt('Pin') }}
    </UiMenuItem>
    <template v-if="folder">
      <UiMenuItem
        v-for="item in folderActions"
        :key="item.icon"
        :icon="item.icon"
        @click="run(item.run)"
      >
        {{ item.label }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line-strong" />
      <UPopover
        mode="hover"
        :open-delay="0"
        :content="{ side: 'right', align: 'start', sideOffset: 2 }"
      >
        <UiMenuItem
          icon="link"
          sub
        >
          {{ tt('Issues project') }}
        </UiMenuItem>
        <template #content>
          <div
            role="menu"
            :aria-label="tt('Issues project')"
            class="max-h-[320px] min-w-[200px] overflow-y-auto border border-accented bg-hover py-1 text-[12.5px]"
          >
            <p
              v-if="!projects.length"
              class="m-0 px-[9px] py-1.5 text-muted"
            >
              {{ tt('No issues projects yet.') }}
            </p>
            <UiMenuItem
              v-for="p in projects"
              :key="p.id"
              role="menuitemradio"
              :checked="p.id === linkedId"
              :title="linked && p.id === linkedId && !linkedHere ? tt('Linked to the parent folder {0}', [linked.folder]) : undefined"
              @click="pick(p.id)"
            >
              <span class="truncate">{{ p.local?.ticker }}<span class="text-muted"> · {{ p.local?.name }}</span></span>
            </UiMenuItem>
            <template v-if="linkedId">
              <div class="my-1 h-px bg-line-strong" />
              <UiMenuItem @click="pick('')">
                {{ tt('Unlink') }}
              </UiMenuItem>
            </template>
          </div>
        </template>
      </UPopover>
    </template>
  </UiMenu>
</template>
