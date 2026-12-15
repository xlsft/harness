<script setup lang="ts">
// Menu of a sidebar group (the "…" on its header, like a session row's): pin, the folder in Finder and on the
// clipboard, and the issues project the folder is linked to — sessions opened there know their project, and the
// agent's Issues tool defaults to it. "+" stays a button of its own on the header. The check marks the project
// the folder resolves to; a binding of a parent folder counts (the device walks up).
import { isDesktop, revealInFolder } from '~~/modules/platform/desktop'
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

const desktop = isDesktop()
const toast = useToast()

const linked = computed(() => {
  let best: FolderProject | undefined
  for (const l of props.links) {
    if (props.folder === l.folder || props.folder.startsWith(l.folder + '/')) {
      if (!best || l.folder.length > best.folder.length) best = l
    }
  }
  return best
})
const linkedId = computed(() => linked.value?.projectId ?? '')
const linkedHere = computed(() => linked.value?.folder === props.folder)

// Runs a menu action; a failure (the server unreachable, say) is shown, not swallowed.
async function run(action: () => unknown) {
  open.value = false
  try {
    await action()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    toast.add({ title: tt('Could not update the group'), description: msg.replace(/^\[\w+\]\s*/, ''), color: 'error' })
  }
}

const copyPath = () => navigator.clipboard.writeText(props.folder)
const pick = (projectId: string) => run(() => emit('bind', projectId))
</script>

<template>
  <UPopover
    v-model:open="open"
    :content="{ side: 'bottom', align: 'start', sideOffset: 4 }"
  >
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
    <template #content>
      <div
        role="menu"
        :aria-label="name"
        class="w-[220px] border border-accented bg-hover py-1 text-[12.5px]"
      >
        <PaneMenuItem
          icon="pin"
          @click="run(() => emit('togglePin'))"
        >
          {{ pinned ? tt('Unpin') : tt('Pin') }}
        </PaneMenuItem>
        <template v-if="folder">
          <PaneMenuItem
            v-if="desktop"
            icon="folder"
            @click="run(() => revealInFolder(folder))"
          >
            {{ tt('Show in Finder') }}
          </PaneMenuItem>
          <PaneMenuItem
            icon="copy"
            @click="run(copyPath)"
          >
            {{ tt('Copy path') }}
          </PaneMenuItem>
          <div class="my-1 h-px bg-line-strong" />
          <UPopover
            mode="hover"
            :open-delay="0"
            :content="{ side: 'right', align: 'start', sideOffset: 2 }"
          >
            <PaneMenuItem
              icon="link"
              sub
            >
              {{ tt('Issues project') }}
            </PaneMenuItem>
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
                <PaneMenuItem
                  v-for="p in projects"
                  :key="p.id"
                  role="menuitemradio"
                  :checked="p.id === linkedId"
                  :title="linked && p.id === linkedId && !linkedHere ? tt('Linked to the parent folder {0}', [linked.folder]) : undefined"
                  @click="pick(p.id)"
                >
                  <span class="truncate">{{ p.local?.ticker }}<span class="text-muted"> · {{ p.local?.name }}</span></span>
                </PaneMenuItem>
                <template v-if="linkedId">
                  <div class="my-1 h-px bg-line-strong" />
                  <PaneMenuItem @click="pick('')">
                    {{ tt('Unlink') }}
                  </PaneMenuItem>
                </template>
              </div>
            </template>
          </UPopover>
        </template>
      </div>
    </template>
  </UPopover>
</template>
