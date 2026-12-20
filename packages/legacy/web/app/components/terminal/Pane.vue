<script setup lang="ts">
import { addContext, type Item } from '~/lib/context'
import { useTerminalDraft } from '~/composables/terminal/useTerminalDraft'
import { useTabMenu } from '~/composables/navigation/useTabMenu'
import { useCopyText } from '~/composables/platform/useCopyText'
import type { PanelControls, UiTab } from '~~/modules/ui/types'
import { useTerminalTabs } from '~/composables/terminal/useTerminalTabs'
import type { SessionState } from '~/lib/session/types'
import type { CursorStyle } from '~/lib/terminal/screen'

const props = defineProps<{ session: SessionState, controls?: PanelControls, menu: string }>()

const { state, tab, remote, selected, create, closeTab, restart } = useTerminalTabs(() => props.session.meta)
const copyText = useCopyText({ color: 'neutral' })

async function killCurrent() {
  menuOpen.value = false
  if (tab.value) await closeTab(tab.value.info.terminalId)
}

const views = ref<Record<string, { clear: () => void, selection: () => string | undefined, paste: (text: string) => boolean | undefined }>>({})
const draft = useTerminalDraft()
const append = useState<string>('composer-append', () => '')
const toast = useToast()
const methods = {
  paste(id: string, text: string) {
    if (id !== selected.value || !text) return
    if (views.value[id]?.paste(text)) {
      if (draft.value?.session === props.session.meta.id && draft.value.text === text) draft.value = undefined
      return
    }
    toast.add({ title: tt('Paste a single line without control characters in this terminal.'), color: 'error' })
  },
  context(event: MouseEvent, id: string) {
    const screen = views.value[id]
    if (!screen || selected.value !== id) return
    const text = screen.selection()
    const items: Item[] = []
    if (text) {
      items.push(
        { label: tt('Copy selection'), icon: 'copy', run: () => copyText(text, tt('Copied')) },
        {
          label: tt('Add to prompt'), icon: 'plus',
          run() {
            append.value = text
          }
        }
      )
    }
    if (tab.value?.exitCode === undefined) {
      items.push({
        label: tt('Paste'), icon: 'clipboard',
        async run() {
          const content = await navigator.clipboard.readText()
          if (views.value[id] === screen) methods.paste(id, content)
        }
      })
    }
    items.push({ label: tt('Clear terminal'), icon: 'trash', divider: true, run: screen.clear })
    addContext(event, items)
  }
}
function clearCurrent() {
  menuOpen.value = false
  if (tab.value) views.value[tab.value.info.terminalId]?.clear()
}

const menuOpen = ref<boolean>(props.menu === 'settings')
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

function resolveTabStatus(item: typeof state.value.tabs[number]): UiTab['status'] {
  if (item.exitCode !== undefined) return { text: item.exitCode, tone: item.exitCode ? 'danger' : undefined }
  if (item.state === 'reconnecting') return { text: '●', tone: 'warning' }
}

const workspaceTabs = computed<UiTab<string>[]>(() => state.value.tabs.map(item => ({
  value: item.info.terminalId,
  title: item.info.cwd,
  label: item.info.title || item.info.cwd.split('/').pop() || 'shell',
  status: resolveTabStatus(item)
})))
const tabMenu = useTabMenu(workspaceTabs, closeTab, entry => create(entry.title))
</script>

<template>
  <UiPanel
    v-model:menu-open="menuOpen"
    :menu-label="tt('Terminal settings')"
    :label="tt('Terminal')"
    :controls="controls"
    :close-label="tt('Close terminal pane')"
    :title="tt('Terminal')"
    :add-label="!remote ? tt('New terminal tab') : undefined"
    @add="create()"
  >
    <template #tabs>
      <UiTabs
        v-model="selected"
        :label="tt('Terminal tabs')"
        :tabs="tabMenu.tabs.value"
        variant="workspace"
        @context="tabMenu.context"
        @close="closeTab"
      >
        <template #leading>
          <UiIcon
            name="term"
            :size="13"
          />
        </template>
      </UiTabs>
    </template>
    <template #menu>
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
    </template>

    <UiEmpty
      v-if="remote"
      variant="panel"
      tone="muted"
      :title="tt('This session runs on {0}; terminals open on the computer a session runs on.', [session.meta.deviceName || tt('another computer')])"
    />
    <UiEmpty
      v-else-if="state.error && !state.tabs.length"
      variant="panel"
      tone="error"
      :title="state.error"
    >
      <UiButton
        size="md"
        @click="create()"
      >
        {{ tt('Try again') }}
      </UiButton>
    </UiEmpty>
    <div
      v-else
      class="relative min-h-0 flex-1"
    >
      <TerminalView
        v-for="t in state.tabs"
        v-show="t.info.terminalId === state.selected"
        :key="t.info.terminalId"
        :ref="(el: any) => { if (el) views[t.info.terminalId] = el; else delete views[t.info.terminalId] }"
        :info="t.info"
        :ticket="t.ticket"
        :active="t.info.terminalId === state.selected"
        :cursor-style="cursorStyle"
        :cursor-blink="blink"
        class="absolute inset-0"
        @contextmenu="methods.context($event, t.info.terminalId)"
        @exit="code => t.exitCode = code"
        @state="s => t.state = s"
      />
    </div>

    <div
      v-if="draft?.session === session.meta.id && tab && tab.exitCode === undefined"
      class="flex items-center gap-2 border-t border-default p-2"
    >
      <textarea
        v-model="draft.text"
        :aria-label="tt('Review terminal input')"
        class="min-w-0 flex-1 resize-y rounded-control bg-surface p-2 font-mono text-xs focus-visible:outline-accent"
      />
      <UiButton
        :disabled="!draft.text"
        @click="methods.paste(tab.info.terminalId, draft.text)"
      >
        {{ tt('Paste') }}
      </UiButton>
      <UiIconButton
        icon="close"
        :label="tt('Cancel')"
        @click="draft = undefined"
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
