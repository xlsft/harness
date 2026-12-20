<script setup lang="ts">
import { useProjectTargets } from '~/composables/session/useSidebarMenu'
import { resolveFolderLink } from '~/lib/issues/folder'
import type { FolderProject, Project } from '~/lib/issues/types'

const props = defineProps<{
  name: string
  // The folder the menu acts on; '' for Chats (sessions without a folder).
  folder: string
  terminal?: boolean
  projectMode?: boolean
  registered?: boolean
  pinned?: boolean
  projects: Project[]
  links: FolderProject[]
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ create: [], edit: [], togglePin: [], bind: [projectId: string] }>()

const targets = useProjectTargets(() => props.folder, () => open.value, !!props.terminal)
const linked = computed(() => resolveFolderLink(props.links, props.folder))
const linkedId = computed(() => linked.value?.projectId ?? '')
const linkedHere = computed(() => linked.value?.folder === props.folder)
</script>

<template>
  <SessionRowMenu
    v-model:open="open"
    kind="group"
    :label="name"
    :folder="folder || undefined"
  >
    <template #leading="{ run }">
      <UiMenuItem
        icon="plus"
        @click="run(() => emit('create'))"
      >
        {{ tt('New session') }}
      </UiMenuItem>
      <UiMenuItem
        v-for="target in targets"
        :key="target.label"
        :icon="target.icon"
        @click="run(target.run)"
      >
        {{ target.label }}
      </UiMenuItem>
      <UiMenuItem
        icon="pin"
        @click="run(() => emit('togglePin'))"
      >
        {{ pinned ? tt('Unpin') : tt('Pin') }}
      </UiMenuItem>
      <UiMenuItem
        v-if="projectMode && folder"
        icon="folder"
        @click="run(() => emit('edit'))"
      >
        {{ registered ? tt('Manage folders') : tt('Create project') }}
      </UiMenuItem>
    </template>
    <template #default="{ run }">
      <UPopover
        v-if="folder && !registered"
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
            class="max-h-[320px] min-w-[200px] overflow-y-auto rounded-box border border-accented bg-hover py-1 text-[12.5px]"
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
              @click="run(() => emit('bind', p.id))"
            >
              <span class="truncate">{{ p.local?.ticker }}<span class="text-muted"> · {{ p.local?.name }}</span></span>
            </UiMenuItem>
            <template v-if="linkedHere">
              <div class="my-1 h-px bg-line-strong" />
              <UiMenuItem @click="run(() => emit('bind', ''))">
                {{ tt('Unlink') }}
              </UiMenuItem>
            </template>
          </div>
        </template>
      </UPopover>
    </template>
  </SessionRowMenu>
</template>
