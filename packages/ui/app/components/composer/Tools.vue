<script setup lang="ts">
import { paneActions, type PaneName } from '~/lib/panes/registry'
import type { SessionState } from '~/lib/session/types'
import { isDesktop } from '~~/modules/platform/desktop'

const emit = defineEmits<{ select: [] }>()
const { isOpen, togglePane } = usePanes()
const store = useSessionStore()
const device = useDeviceStore()
const picker = useDemoRecordingPicker()

const methods = {
  choose(pane: PaneName) {
    togglePane(pane)
    emit('select')
  },
  recordDemo() {
    if (store.currentId) picker.open(store.currentId)
    emit('select')
  },
  toggleAwake() {
    // Wait for the client's update before changing the check mark.
    if (store.currentId) store.quietly(store.setKeepAwake(store.currentId, !current.value?.meta.keepAwake))
  }
}

const current = computed<SessionState | undefined>(() => store.sessions[store.currentId])
const local = computed<boolean>(() => !!current.value && !current.value.meta.remote)
const items = computed<ReturnType<typeof paneActions>>(() => paneActions('tool', local.value, current.value?.meta.unsupported))
const canRecord = computed<boolean>(() => local.value && device.canRecord && !current.value?.demoRecording?.recording)
const showAwake = computed<boolean>(() => !!current.value && keepAwakeAvailable(current.value.meta, {
  desktop: isDesktop(),
  controlling: !!store.remoteControl[store.currentId]
}))
</script>

<template>
  <div
    role="menu"
    :aria-label="tt('Tools')"
    class="menu-panel w-[290px] overflow-hidden p-0"
  >
    <UiMenuItem
      v-for="item in items"
      :key="item.pane"
      role="menuitemcheckbox"
      :checked="isOpen(item.pane)"
      :icon="item.icon"
      :kbd="item.kbd"
      gap="gap-2.5"
      @click="methods.choose(item.pane)"
    >
      {{ item.label }}
    </UiMenuItem>
    <template v-if="canRecord">
      <div class="h-px bg-line" />
      <UiMenuItem
        icon="monitor"
        gap="gap-2.5"
        @click="methods.recordDemo"
      >
        <span class="flex min-w-0 flex-col gap-px">
          <span class="text-strong">{{ tt('Record a demo') }}</span>
          <span class="text-[11px] text-muted">{{ tt('Show a workflow once; the agent turns it into a skill') }}</span>
        </span>
      </UiMenuItem>
    </template>
    <template v-if="showAwake">
      <div class="h-px bg-line-strong" />
      <UiMenuItem
        role="menuitemcheckbox"
        :checked="current?.meta.keepAwake"
        icon="sun"
        gap="gap-2.5"
        reserve
        @click="methods.toggleAwake"
      >
        <span class="flex min-w-0 flex-col gap-px">
          <span class="text-strong">{{ tt('Keep computer awake') }}</span>
          <span class="text-[11px] text-muted">{{ tt('While this session works') }}</span>
        </span>
      </UiMenuItem>
    </template>
  </div>
</template>
