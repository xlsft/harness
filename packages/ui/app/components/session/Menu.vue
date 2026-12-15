<script setup lang="ts">
// Menu of one session (the "…" on a sidebar row, or a right click on it): show in Finder, copy path, pin,
// mark as unread, rename, fork, archive, delete. While it is open the letter keys pick an item. Delete asks
// first: the first click (or D) turns the row into a confirmation, the second deletes. A session of another
// machine has no local folder (no Finder / path), and "Continue here" forks it into a folder of this machine.
// A sub-session row (`sub`) has its own menu: Open in ▸, pin, unread, rename, fork, Detach to top level, archive,
// delete. "Move to a host…" opens the confirmation of a move to an always-on host. Archiving takes the sub-sessions along; deleting detaches them first (they stay as top-level sessions).
import type { SessionState } from '~/lib/session/types'
import { isDesktop, revealInFolder } from '~~/modules/platform/desktop'
import { ExportFormat } from '~/lib/library/types'
import { saveFile } from '~/lib/download'

const props = withDefaults(defineProps<{
  session: SessionState
  // Listed under its parent (a fork).
  sub?: boolean
  // How many sub-sessions it has (any depth), for the archive and delete wording.
  children?: number
}>(), { sub: false, children: 0 })
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ rename: [] }>()

// The sidebar mounts its rows twice (the aside and the slide-over of UDashboardSidebar) and both copies share
// the parent's open state; only the copy whose trigger is visible may show the menu (and its letter keys).
const trigger = ref<HTMLButtonElement | null>(null)
const shown = computed({
  get: () => open.value && !!trigger.value?.offsetParent,
  set: v => (open.value = v)
})

const store = useSessionStore()
const library = useLibraryStore()
const route = useRoute()
const desktop = isDesktop()
const id = computed(() => props.session.meta.id)
const pinned = computed(() => props.session.meta.pinned)
const unread = computed(() => props.session.meta.unread)
const remote = computed(() => props.session.meta.remote)
const confirmDelete = ref(false)

const toast = useToast()

// Runs a menu action; a failure (the server unreachable, say) is shown, not swallowed.
async function run(action: () => unknown) {
  open.value = false
  try {
    await action()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    toast.add({ title: tt('Could not update the session'), description: msg.replace(/^\[\w+\]\s*/, ''), color: 'error' })
  }
}

const copyPath = () => navigator.clipboard.writeText(props.session.meta.cwd)

// The client renders the file; a session of another machine is read from the server.
async function exportAs(format: ExportFormat) {
  const file = await library.exportSession(id.value, format)
  await saveFile(file.name, async () => file.content, toast)
}
const exportMarkdown = () => exportAs(ExportFormat.MARKDOWN)
const exportJsonl = () => exportAs(ExportFormat.JSONL)

// "Open in" targets: this window, or a new browser tab (the UI opens ?session=<id>; not in the desktop app).
const openTargets = computed(() => [
  { label: tt('This window'), run: openHere },
  ...(desktop ? [] : [{ label: tt('New tab'), run: openInTab }])
])
function openHere() {
  store.open(id.value)
  if (route.path !== '/' || route.query.new) return navigateTo({ path: '/' })
}
function openInTab() {
  const url = new URL(window.location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('session', id.value)
  window.open(url.toString(), '_blank', 'noopener')
}

const canFork = computed(() => !store.sessions[id.value]?.meta.unsupported.includes('fork'))
// Moving to an always-on host (docs/design/hosts.md, decision 26): only the confirmation opens here.
const moving = useMoveSession()
const canMove = computed(() => !remote.value && !props.session.meta.moved && !props.session.meta.noFolder && props.session.meta.engine === 'harness')
const openMove = () => {
  moving.value = id.value
}
const actions: Record<string, () => unknown> = {
  p: () => store.setPinned(id.value, !pinned.value),
  u: () => store.setUnread(id.value, !unread.value),
  r: () => emit('rename'),
  f: async () => {
    if (!canFork.value) return
    if (remote.value) return navigateTo({ path: '/', query: { new: '1', fork: id.value } })
    await store.fork(id.value)
    if (route.path !== '/') await navigateTo('/')
  },
  a: () => store.archive(id.value)
}
const detach = () => store.detach(id.value)

// Deleting cannot be undone: the first press asks, the second deletes.
function remove() {
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  run(() => store.deleteSession(id.value))
}

function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key.toLowerCase() === 'd') {
    e.preventDefault()
    remove()
    return
  }
  const action = actions[e.key.toLowerCase()]
  if (!action) return
  e.preventDefault()
  run(action)
}
watch(shown, (v) => {
  confirmDelete.value = false
  if (v) document.addEventListener('keydown', onKey)
  else document.removeEventListener('keydown', onKey)
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <UPopover
    v-model:open="shown"
    :content="{ side: 'bottom', align: 'start', sideOffset: 4 }"
  >
    <button
      ref="trigger"
      type="button"
      :aria-label="tt('More for {0}', [session.meta.title])"
      class="flex size-5 shrink-0 items-center justify-center text-muted hover:bg-hover hover:text-strong"
      :class="open ? 'flex bg-hover text-strong' : 'hidden group-hover/row:flex'"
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
        :aria-label="session.meta.title"
        class="w-[220px] border border-accented bg-hover py-1 text-[12.5px]"
      >
        <UPopover
          v-if="sub"
          mode="hover"
          :open-delay="0"
          :content="{ side: 'right', align: 'start', sideOffset: 2 }"
        >
          <PaneMenuItem
            icon="external"
            sub
          >
            {{ tt('Open in') }}
          </PaneMenuItem>
          <template #content>
            <div
              role="menu"
              :aria-label="tt('Open in')"
              class="min-w-[160px] border border-accented bg-hover py-1 text-[12.5px]"
            >
              <PaneMenuItem
                v-for="t in openTargets"
                :key="t.label"
                @click="run(t.run)"
              >
                {{ t.label }}
              </PaneMenuItem>
            </div>
          </template>
        </UPopover>
        <PaneMenuItem
          v-if="desktop && !remote && !sub"
          icon="folder"
          @click="run(() => revealInFolder(session.meta.cwd))"
        >
          {{ tt('Show in Finder') }}
        </PaneMenuItem>
        <template v-if="!remote && !sub">
          <PaneMenuItem
            icon="copy"
            @click="run(copyPath)"
          >
            {{ tt('Copy path') }}
          </PaneMenuItem>
          <div class="my-1 h-px bg-line-strong" />
        </template>
        <PaneMenuItem
          icon="download"
          @click="run(exportMarkdown)"
        >
          {{ tt('Export as Markdown') }}
        </PaneMenuItem>
        <PaneMenuItem
          icon="download"
          @click="run(exportJsonl)"
        >
          {{ tt('Export as JSONL') }}
        </PaneMenuItem>
        <div class="my-1 h-px bg-line-strong" />
        <PaneMenuItem
          icon="pin"
          value="P"
          @click="run(actions.p!)"
        >
          {{ pinned ? tt('Unpin') : tt('Pin') }}
        </PaneMenuItem>
        <PaneMenuItem
          icon="dot"
          value="U"
          @click="run(actions.u!)"
        >
          {{ unread ? tt('Mark as read') : tt('Mark as unread') }}
        </PaneMenuItem>
        <PaneMenuItem
          icon="edit"
          value="R"
          @click="run(actions.r!)"
        >
          {{ tt('Rename') }}
        </PaneMenuItem>
        <PaneMenuItem
          v-if="canFork"
          icon="branch"
          value="F"
          @click="run(actions.f!)"
        >
          {{ remote ? tt('Continue here…') : tt('Fork') }}
        </PaneMenuItem>
        <PaneMenuItem
          v-if="canMove"
          icon="arrow-up-right"
          @click="run(openMove)"
        >
          {{ tt('Move to an always-on machine…') }}
        </PaneMenuItem>
        <template v-if="sub">
          <div class="my-1 h-px bg-line-strong" />
          <PaneMenuItem
            icon="arrow-up-right"
            @click="run(detach)"
          >
            {{ tt('Detach to top level') }}
          </PaneMenuItem>
        </template>
        <div class="my-1 h-px bg-line-strong" />
        <PaneMenuItem
          icon="archive"
          value="A"
          :title="children ? tt('Its {0} sub-session{1} are archived too', [children, children === 1 ? '' : 's']) : undefined"
          @click="run(actions.a!)"
        >
          {{ tt('Archive') }}
        </PaneMenuItem>
        <PaneMenuItem
          icon="trash"
          value="D"
          danger
          :title="children ? tt('Sub-sessions stay, moved to the top level') : undefined"
          @click="remove"
        >
          {{ confirmDelete ? (children ? tt('Delete? Sub-sessions stay') : tt('Delete for good?')) : tt('Delete') }}
        </PaneMenuItem>
      </div>
    </template>
  </UPopover>
</template>
