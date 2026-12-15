<script setup lang="ts">
// Tools menu (HeaderMenu.dc.html): opens or closes a right pane; the check marks the panes open now. Keep
// computer awake holds off sleep while this session works: the client does it, the switch shows what it reports, and
// keepAwakeAvailable says who gets the switch.
import type { IconName } from '~~/modules/ui/utils/icons'
import type { PaneName } from '~/composables/usePanes'
import { isDesktop } from '~~/modules/platform/desktop'

const emit = defineEmits<{ select: [] }>()
const { isOpen, togglePane } = usePanes()
const store = useSessionStore()
const device = useDeviceStore()
const current = computed(() => store.sessions[store.currentId])
const showAwake = computed(() => !!current.value && keepAwakeAvailable(current.value.meta, { desktop: isDesktop(), controlling: !!store.remoteControl[store.currentId] }))
const awake = computed({
  get: () => !!current.value?.meta.keepAwake,
  set: (on: boolean) => {
    if (store.currentId) store.quietly(store.setKeepAwake(store.currentId, on))
  }
})

// Panes of features the session's engine has not got are not offered.
const FEATURE_OF: Partial<Record<PaneName, string>> = { sidechat: 'side_chat', tasks: 'background_tasks', agents: 'sub_sessions' }
const allItems: { pane: PaneName, label: string, icon: IconName, kbd?: string }[] = [
  { pane: 'terminal', label: tt('Terminal'), icon: 'term', kbd: 'meta+j' },
  { pane: 'browser', label: tt('Browser'), icon: 'globe-stand', kbd: 'meta+shift+b' },
  { pane: 'files', label: tt('Files'), icon: 'folder', kbd: 'meta+shift+e' },
  { pane: 'diff', label: tt('Changes'), icon: 'diff' },
  { pane: 'sidechat', label: tt('Side chat'), icon: 'chat', kbd: 'meta+;' },
  { pane: 'tasks', label: tt('Background tasks'), icon: 'diamond' },
  { pane: 'agents', label: tt('Agents'), icon: 'ai' },
  { pane: 'simulator', label: tt('iOS Simulator'), icon: 'phone' }
]
// Device-local tools (the iOS Simulator, recording a demo) only for a session of this machine; the client says when
// they are not available here (no Xcode, not a Mac, computer use off).
const local = computed(() => !!current.value && !current.value.meta.remote)
const LOCAL_ONLY: PaneName[] = ['simulator']
const items = computed(() => allItems.filter(i => !current.value?.meta.unsupported.includes(FEATURE_OF[i.pane] ?? '') && (local.value || !LOCAL_ONLY.includes(i.pane))))
const picker = useDemoRecordingPicker()
const canRecord = computed(() => local.value && device.canRecord && !current.value?.demoRecording?.recording)

function recordDemo() {
  if (store.currentId) picker.open(store.currentId)
  emit('select')
}

function choose(p: PaneName) {
  togglePane(p)
  emit('select')
}
</script>

<template>
  <div
    role="menu"
    :aria-label="tt('Tools')"
    class="menu-panel w-[290px] overflow-hidden p-0"
  >
    <div
      v-for="m in items"
      :key="m.pane"
      role="menuitemcheckbox"
      :aria-checked="isOpen(m.pane)"
      class="flex cursor-pointer items-center gap-2.5 rounded-none px-3 py-[7px] hover:bg-raised"
      @click="choose(m.pane)"
    >
      <UiIcon :name="m.icon" />
      <span class="flex-1">{{ m.label }}</span>
      <UiKeys
        v-if="m.kbd"
        :keys="m.kbd"
      />
      <UiIcon
        v-if="isOpen(m.pane)"
        name="check"
        :size="14"
        class="text-accent"
      />
    </div>
    <template v-if="canRecord">
      <div class="h-px bg-line" />
      <div
        role="menuitem"
        class="flex cursor-pointer items-center gap-2.5 rounded-none px-3 py-2 hover:bg-raised"
        @click="recordDemo"
      >
        <UiIcon
          name="monitor"
          class="text-muted"
        />
        <span class="flex flex-1 flex-col gap-px"><span class="text-strong">{{ tt('Record a demo') }}</span><span class="text-[11px] text-muted">{{ tt('Show a workflow once; the agent turns it into a skill') }}</span></span>
      </div>
    </template>
    <template v-if="showAwake">
      <div class="h-px bg-line-strong" />
      <div
        role="menuitemcheckbox"
        :aria-checked="awake"
        class="flex cursor-pointer items-center gap-2.5 rounded-none px-3 py-2 hover:bg-raised"
        @click="awake = !awake"
      >
        <UiIcon
          name="sun"
          class="text-muted"
        />
        <span class="flex flex-1 flex-col gap-px"><span class="text-strong">{{ tt('Keep computer awake') }}</span><span class="text-[11px] text-muted">{{ tt('While this session works') }}</span></span>
        <UiToggle
          v-model="awake"
          :label="tt('Keep computer awake')"
          @click.stop
        />
      </div>
    </template>
  </div>
</template>
