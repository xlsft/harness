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
      <UiMenu
        v-if="folder && !registered"
        :label="tt('Issues project')"
        :submenu="{ icon: 'link' }"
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
      </UiMenu>
    </template>
  </SessionRowMenu>
</template>
