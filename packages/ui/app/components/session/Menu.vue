<script setup lang="ts">
import { useSessionNavigation } from '~/composables/session/useSessionNavigation'
import { useSessionTargets, useSidebarMenu } from '~/composables/session/useSidebarMenu'
import type { SessionState } from '~/lib/session/types'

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
const route = useRoute()
const { openSession } = useSessionNavigation()
const id = computed(() => props.session.meta.id)
const pinned = computed(() => props.session.meta.pinned)
const unread = computed(() => props.session.meta.unread)
const remote = computed(() => props.session.meta.remote)
const confirmDelete = ref(false)

const { run, folderActions } = useSidebarMenu(open, 'session', () => props.session.meta.cwd)
const { openTargets, exportTargets } = useSessionTargets(id, () => openSession(id.value))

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
  <UiMenu
    v-model:open="shown"
    :label="session.meta.title"
    align="start"
  >
    <template #trigger>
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
    </template>
    <UPopover
      v-if="sub"
      mode="hover"
      :open-delay="0"
      :content="{ side: 'right', align: 'start', sideOffset: 2 }"
    >
      <UiMenuItem
        icon="external"
        sub
      >
        {{ tt('Open in') }}
      </UiMenuItem>
      <template #content>
        <div
          role="menu"
          :aria-label="tt('Open in')"
          class="min-w-[160px] border border-accented bg-hover py-1 text-[12.5px]"
        >
          <UiMenuItem
            v-for="t in openTargets"
            :key="t.label"
            @click="run(t.run)"
          >
            {{ t.label }}
          </UiMenuItem>
        </div>
      </template>
    </UPopover>
    <template v-if="!remote && !sub">
      <UiMenuItem
        v-for="item in folderActions"
        :key="item.icon"
        :icon="item.icon"
        @click="run(item.run)"
      >
        {{ item.label }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line-strong" />
    </template>
    <UiMenuItem
      v-for="item in exportTargets"
      :key="item.label"
      icon="download"
      @click="run(item.run)"
    >
      {{ item.label }}
    </UiMenuItem>
    <div class="my-1 h-px bg-line-strong" />
    <UiMenuItem
      icon="pin"
      value="P"
      @click="run(actions.p!)"
    >
      {{ pinned ? tt('Unpin') : tt('Pin') }}
    </UiMenuItem>
    <UiMenuItem
      icon="dot"
      value="U"
      @click="run(actions.u!)"
    >
      {{ unread ? tt('Mark as read') : tt('Mark as unread') }}
    </UiMenuItem>
    <UiMenuItem
      icon="edit"
      value="R"
      @click="run(actions.r!)"
    >
      {{ tt('Rename') }}
    </UiMenuItem>
    <UiMenuItem
      v-if="canFork"
      icon="branch"
      value="F"
      @click="run(actions.f!)"
    >
      {{ remote ? tt('Continue here…') : tt('Fork') }}
    </UiMenuItem>
    <UiMenuItem
      v-if="canMove"
      icon="arrow-up-right"
      @click="run(openMove)"
    >
      {{ tt('Move to an always-on machine…') }}
    </UiMenuItem>
    <template v-if="sub">
      <div class="my-1 h-px bg-line-strong" />
      <UiMenuItem
        icon="arrow-up-right"
        @click="run(detach)"
      >
        {{ tt('Detach to top level') }}
      </UiMenuItem>
    </template>
    <div class="my-1 h-px bg-line-strong" />
    <UiMenuItem
      icon="archive"
      value="A"
      :title="children ? tt('Its {0} sub-session{1} are archived too', [children, children === 1 ? '' : 's']) : undefined"
      @click="run(actions.a!)"
    >
      {{ tt('Archive') }}
    </UiMenuItem>
    <UiMenuItem
      icon="trash"
      value="D"
      danger
      :title="children ? tt('Sub-sessions stay, moved to the top level') : undefined"
      @click="remove"
    >
      {{ confirmDelete ? (children ? tt('Delete? Sub-sessions stay') : tt('Delete for good?')) : tt('Delete') }}
    </UiMenuItem>
  </UiMenu>
</template>
