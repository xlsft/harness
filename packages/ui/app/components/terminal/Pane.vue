<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import type { PanelControls } from '~~/modules/ui/types'
import { useTerminalTabs } from '~/composables/terminal/useTerminalTabs'
import type { SessionState } from '~/lib/session/types'
import type { CursorStyle } from '~/lib/terminal/screen'

const props = defineProps<{ session: SessionState, controls?: PanelControls, menu: string }>()

const { state, tab, remote, selected, create, closeTab, restart } = useTerminalTabs(() => props.session.meta)
const copyText = useCopyText({ color: 'neutral' })

async function killCurrent() {
  menuOpen.value = false
  if (tab.value) await closeTab(tab.value.info.id)
}

const views = ref<Record<string, { clear: () => void }>>({})
function clearCurrent() {
  menuOpen.value = false
  if (tab.value) views.value[tab.value.info.id]?.clear()
}

const menuOpen = ref(props.menu === 'settings')
const cursorMenu = ref(false)
watch(menuOpen, (v) => {
  if (!v) cursorMenu.value = false
})
const cursorLabels = computed<Record<CursorStyle, string>>(() => ({
  block: tt('Block'),
  bar: tt('Bar'),
  underline: tt('Underline')
}))
const cursorStyle = ref<CursorStyle>('block')
const blink = ref(true)

const workspaceTabs = computed<{ value: string, label: string, title: string, item: typeof state.value.tabs[number] }[]>(() => state.value.tabs.map(item => ({
  value: item.info.id,
  title: item.info.cwd,
  label: item.info.title || item.info.cwd.split('/').pop() || 'shell',
  item
})))
</script>

<template>
  <UiPanel
    :label="tt('Terminal')"
    :controls="controls"
    :close-label="tt('Close terminal pane')"
    :title="tt('Terminal')"
    :add-label="!remote ? tt('New terminal tab') : undefined"
    @add="create()"
  >
    <template #tabs>
      <UiTabs
        v-slot="{ tab: entry }"
        v-model="selected"
        :label="tt('Terminal tabs')"
        :tabs="workspaceTabs"
        variant="workspace"
        @close="closeTab"
      >
        <UiIcon
          name="term"
          :size="13"
        /><span class="truncate">{{ entry.label }}</span><span
          v-if="entry.item.exitCode !== undefined"
          class="text-[11px]"
          :class="entry.item.exitCode ? 'text-bad' : 'text-muted'"
        >{{ entry.item.exitCode }}</span><span
          v-else-if="entry.item.state === 'reconnecting'"
          class="text-[11px] text-warn"
        >●</span>
      </UiTabs>
    </template>
    <template #actions>
      <UiMenu
        v-model:open="menuOpen"
        :label="tt('Terminal settings')"
      >
        <UiMenuItem
          :highlight="cursorMenu"
          :value="cursorLabels[cursorStyle]"
          :aria-expanded="cursorMenu"
          sub
          @click="cursorMenu = !cursorMenu"
        >
          {{ tt('Cursor style') }}
        </UiMenuItem>
        <div
          v-if="cursorMenu"
          role="group"
          :aria-label="tt('Cursor style')"
          class="pl-3"
        >
          <UiMenuItem
            v-for="(label, style) in cursorLabels"
            :key="style"
            role="menuitemradio"
            gap="gap-0"
            :checked="cursorStyle === style"
            :active="cursorStyle === style"
            @click="cursorStyle = style; menuOpen = false"
          >
            {{ label }}
          </UiMenuItem>
        </div>
        <UiMenuItem
          role="menuitemcheckbox"
          :checked="blink"
          @click="blink = !blink"
        >
          {{ tt('Blink cursor') }}
        </UiMenuItem>
        <div class="my-1 h-px bg-line-strong" />
        <UiMenuItem
          :disabled="!tab"
          @click="clearCurrent"
        >
          {{ tt('Clear') }}
        </UiMenuItem>
        <UiMenuItem
          :disabled="!tab"
          @click="tab && copyText(tab.info.cwd, tt('Path copied')); menuOpen = false"
        >
          {{ tt('Copy working directory') }}
        </UiMenuItem>
        <UiMenuItem
          danger
          :disabled="!tab"
          @click="killCurrent"
        >
          {{ tt('Kill process') }}
        </UiMenuItem>
      </UiMenu>
    </template>

    <p
      v-if="remote"
      class="m-0 flex flex-1 items-center justify-center px-6 text-center text-[12.5px] text-muted"
    >
      {{ tt('This session runs on {0}; terminals open on the computer a session runs on.', [session.meta.deviceName || 'another computer']) }}
    </p>
    <p
      v-else-if="state.error && !state.tabs.length"
      class="m-0 flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-[12.5px] text-muted"
    >
      <span class="text-bad">{{ state.error }}</span>
      <UiButton
        size="md"
        @click="create()"
      >
        {{ tt('Try again') }}
      </UiButton>
    </p>
    <div
      v-else
      class="relative min-h-0 flex-1"
    >
      <TerminalView
        v-for="t in state.tabs"
        v-show="t.info.id === state.selected"
        :key="t.info.id"
        :ref="(el: any) => { if (el) views[t.info.id] = el; else delete views[t.info.id] }"
        :info="t.info"
        :ticket="t.ticket"
        :active="t.info.id === state.selected"
        :cursor-style="cursorStyle"
        :cursor-blink="blink"
        class="absolute inset-0"
        @exit="code => t.exitCode = code"
        @state="s => t.state = s"
      />
    </div>

    <div
      v-if="tab && tab.exitCode !== undefined"
      class="flex items-center gap-[9px] border-t border-l-2 border-t-line px-3 py-2 text-[12px] text-muted"
      :class="tab.exitCode ? 'border-l-bad' : 'border-l-line'"
    >
      {{ tt('Process exited with code') }} <span :class="tab.exitCode ? 'text-bad' : 'text-strong'">{{ tab.exitCode }}</span><span class="flex-1" />
      <button
        type="button"
        class="border border-line px-[9px] py-[2px] text-[11px] text-strong hover:bg-hover"
        :disabled="tab.restarting"
        @click="restart"
      >
        {{ tt('Restart') }}
      </button>
    </div>
  </UiPanel>
</template>
