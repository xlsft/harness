<script setup lang="ts">
import { useTabMenu } from '~/composables/navigation/useTabMenu'
import type { PanelControls, UiTab } from '~~/modules/ui/types'
import { useCopyText } from '~/composables/platform/useCopyText'
import { usePanes } from '~/composables/panes/usePanes'
import { useSessionBrowser } from '~/composables/browser/useSessionBrowser'
import type { ViewportPreset } from '~/lib/browser/state'
import type { SessionState } from '~/lib/session/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls, menu: string }>()
const toast = useToast()
const copyText = useCopyText()
const { closePane } = usePanes()
const {
  remote, connected, availability, installing, state, link, error,
  address, editing, tabs, tab, blank, takenOver, realChrome, recording, chromeAvailable,
  view, inspector, dock, navigation, stopPhase, switchChrome, toggleRecording, start, install, go, clearData, stopBrowser, interrupt
} = useSessionBrowser(() => props.session)
const { canvas, stage, frame, drawn, preset, pickViewport, resolveTarget, mouse, onMove, onWheel, onKey, onPaste } = view
const { canvas: toolsCanvas } = inspector
const pageStyle = computed(() => {
  const bounds = dock.value
  if (!bounds) return
  return {
    left: `${100 * bounds.x / bounds.outerWidth}%`,
    top: `${100 * bounds.y / bounds.outerHeight}%`,
    width: `${100 * bounds.width / bounds.outerWidth}%`,
    height: `${100 * bounds.height / bounds.outerHeight}%`
  }
})
const viewportBar = ref<boolean>(false)

const PRESETS: { key: ViewportPreset, label: string }[] = [
  { key: 'custom', label: tt('Fit') },
  { key: 'tablet', label: tt('Tablet') },
  { key: 'mobile', label: tt('Phone') }
]
const tabLetter = (t: { title: string, url: string }) => (t.title || t.url.replace(/^\w+:\/\/(www\.)?/, '') || '·').charAt(0).toUpperCase()

const action = computed(() => props.session.browserAction)
const acting = computed(() => action.value?.phase === 'started')
const target = computed(() => acting.value ? resolveTarget(action.value?.rect) : null)

const menuOpen = ref<boolean>(props.menu === 'settings')
function handleShortcut(event: KeyboardEvent) {
  if (!tab.value || realChrome.value || event.isComposing) return
  const inspect = event.code === 'KeyI' && (
    (event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey)
    || (event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey)
  )
  if (event.key !== 'F12' && !inspect) return
  event.preventDefault()
  event.stopPropagation()
  if (event.type === 'keydown' && !event.repeat) void runMenu('devTools')
}

async function runMenu(command: 'copy' | 'clear' | 'stop' | 'devTools') {
  menuOpen.value = false
  if (command === 'devTools') return navigation.toggleDevTools()
  if (command === 'copy') {
    if (tab.value?.url) await copyText(tab.value.url)
  } else if (command === 'clear') {
    if (await clearData()) toast.add({ title: tt('Browsing data cleared'), color: 'neutral' })
  } else if (await stopBrowser()) closePane('browser')
}

function closeTab(id: string) {
  if (tabs.value.length === 1 && tabs.value[0]?.id === id) return runMenu('stop')
  navigation.closeTab(id)
}

const historyButtons = computed(() => [
  { icon: 'arrow-left', label: tt('Back'), enabled: tab.value?.canGoBack, run: navigation.back },
  { icon: 'arrow-right', label: tt('Forward'), enabled: tab.value?.canGoForward, run: navigation.forward }
] as const)

type BrowserTab = UiTab<string> & { item: typeof tabs.value[number] }
const workspaceTabs = computed<BrowserTab[]>(() => tabs.value.map<BrowserTab>(item => ({
  value: item.id,
  title: item.url,
  label: item.title || item.url || tt('New tab'),
  status: item.consoleErrors
    ? { text: item.consoleErrors, tone: 'danger', title: `${item.consoleErrors} console errors` }
    : undefined,
  item
})))
const tabMenu = useTabMenu(workspaceTabs, closeTab, entry => navigation.newTab(entry.item.url))
</script>

<template>
  <UiPanel
    v-model:menu-open="menuOpen"
    :menu-label="tt('Browser settings')"
    :label="tt('Browser')"
    :controls="controls"
    :close-label="tt('Close browser')"
    :add-label="state ? tt('New browser tab') : undefined"
    toolbar-size="sm"
    @keydown.capture="handleShortcut"
    @keyup.capture="handleShortcut"
    @add="navigation.newTab()"
  >
    <template #tabs>
      <UiTabs
        :model-value="tab?.id"
        :label="tt('Browser tabs')"
        :tabs="tabMenu.tabs.value"
        variant="workspace"
        @context="tabMenu.context"
        @update:model-value="navigation.switchTab($event)"
        @close="closeTab"
      >
        <template #leading="{ tab: entry }">
          <UiIcon
            v-if="entry.item.loading"
            name="loading"
            spin
            :size="13"
            class="text-accent"
          />
          <span
            v-else
            class="flex size-3.5 shrink-0 items-center justify-center bg-raised text-[9px] text-strong not-italic"
          >{{ tabLetter(entry.item) }}</span>
        </template>
      </UiTabs>
    </template>
    <template #menu>
      <UiMenuItem
        :disabled="!tab?.url"
        @click="runMenu('copy')"
      >
        {{ tt('Copy page address') }}
      </UiMenuItem>
      <UiMenuItem
        v-if="!realChrome"
        :disabled="!tab"
        @click="runMenu('devTools')"
      >
        {{ tt('Chrome DevTools') }}
      </UiMenuItem>
      <UiMenuItem @click="runMenu('clear')">
        {{ tt('Clear browsing data') }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line-strong" />
      <UiMenuItem
        danger
        :disabled="stopPhase === 'pending'"
        @click="runMenu('stop')"
      >
        {{ tt('Stop browser') }}
      </UiMenuItem>
    </template>

    <template #toolbar>
      <UiIconButton
        v-for="button in historyButtons"
        :key="button.icon"
        :size="30"
        :icon="button.icon"
        :label="button.label"
        :disabled="!button.enabled"
        @click="button.run"
      />
      <UiIconButton
        :size="30"
        :icon="tab?.loading ? 'close' : 'reload'"
        :label="tab?.loading ? tt('Stop') : tt('Reload')"
        :disabled="!state"
        @click="navigation.reload"
      />
      <label class="min-w-0 flex-1">
        <span class="sr-only">{{ tt('Address') }}</span>
        <UiInput
          v-model="address"
          icon="globe"
          size="regular"
          class="w-full bg-surface"
          spellcheck="false"
          autocapitalize="off"
          autocorrect="off"
          :placeholder="tt('Type a URL')"
          :disabled="!state"
          @focus="editing = true"
          @blur="editing = false"
          @keydown.enter="go"
        />
      </label>
      <UiIconButton
        :size="30"
        icon="play"
        :label="recording ? tt('Stop recording') : tt('Record as GIF')"
        :pressed="recording"
        :disabled="!state"
        @click="toggleRecording"
      />
      <UiIconButton
        :size="30"
        icon="phone"
        :label="tt('Viewport')"
        :pressed="viewportBar"
        :disabled="!state"
        @click="viewportBar = !viewportBar"
      />
    </template>

    <BrowserPreviewBar
      v-if="!remote && connected"
      :session-id="session.meta.id"
    />

    <div
      v-if="realChrome"
      class="flex shrink-0 items-center gap-[9px] border-b border-line bg-surface px-3 py-1.5 text-[12px] text-muted"
      role="status"
    >
      <UiIcon
        name="globe"
        :size="14"
        class="shrink-0 text-warn"
      />
      <span class="min-w-0 flex-1 truncate">{{ tt('In your own Chrome, with your sign-ins. The agent reaches only sites you allow.') }}</span>
      <UiButton @click="switchChrome(false)">
        {{ tt('Back to its own browser') }}
      </UiButton>
    </div>
    <div
      v-else-if="chromeAvailable && !remote"
      class="flex shrink-0 items-center gap-[9px] border-b border-line px-3 py-1 text-[12px] text-muted"
    >
      <span class="min-w-0 flex-1 truncate">{{ tt('Chrome is running with remote debugging on.') }}</span>
      <UiButton @click="switchChrome(true)">
        {{ tt('Use my Chrome') }}
      </UiButton>
    </div>
    <p
      v-if="state?.lastRecording && !recording"
      class="shrink-0 truncate border-b border-line px-3 py-1 text-[12px] text-muted"
      role="status"
    >
      {{ tt('Recording saved: {0}', [state.lastRecording]) }}
    </p>

    <!-- What the agent is doing here -->
    <div
      v-if="acting || takenOver"
      class="flex shrink-0 items-center gap-[9px] border-b border-line bg-surface px-3 py-1.5 text-[12px] text-muted"
    >
      <UiIcon
        name="ai"
        :size="14"
        class="shrink-0 text-accent"
      />
      <span class="shrink-0 text-strong">{{ takenOver ? tt('You have the browser') : tt('The agent is using the browser') }}</span>
      <span
        v-if="!takenOver && action"
        class="min-w-0 truncate"
      >{{ tt('· step {0} · {1}', [action.step, action.label]) }}</span>
      <span class="flex-1" />
      <UiButton @click="navigation.takeover">
        {{ takenOver ? tt('Hand back') : tt('Take over') }}
      </UiButton>
      <UiButton
        v-if="!takenOver"
        tone="danger"
        @click="interrupt"
      >
        {{ tt('Stop') }}
      </UiButton>
    </div>

    <div
      v-if="viewportBar"
      class="flex shrink-0 items-center justify-center gap-1 border-b border-line px-3 py-[5px] text-[11.5px] text-muted"
    >
      <UiButton
        v-for="p in PRESETS"
        :key="p.key"
        variant="ghost"
        :tone="preset === p.key ? 'default' : 'muted'"
        :aria-pressed="preset === p.key"
        :class="preset === p.key && 'bg-raised'"
        @click="pickViewport(p.key)"
      >
        {{ p.label }}
      </UiButton>
      <span
        v-if="frame"
        class="ml-2 tabular-nums"
      >{{ frame.width }} × {{ frame.height }}</span>
    </div>

    <UiNotice
      v-if="error"
      variant="error"
      appearance="bar"
    >
      {{ error }}
      <template #actions>
        <UiButton @click="stopPhase === 'failed' ? runMenu('stop') : start()">
          {{ tt('Try again') }}
        </UiButton>
      </template>
    </UiNotice>
    <UiNotice
      v-else-if="link === 'reconnecting'"
      variant="warning"
      appearance="bar"
    >
      {{ tt('Reconnecting to the browser…') }}
    </UiNotice>

    <div
      ref="stage"
      class="relative flex min-h-0 flex-1 items-start justify-center overflow-hidden"
    >
      <!-- The page -->
      <div
        v-show="state && (!blank || dock) && frame"
        class="relative shrink-0"
        :class="{ 'motion-safe:transition-[width,height] motion-safe:duration-75 motion-safe:ease-out': preset === 'custom' && !realChrome }"
        :style="{ width: `${drawn.width}px`, height: `${drawn.height}px` }"
      >
        <canvas
          v-show="dock"
          ref="toolsCanvas"
          tabindex="0"
          :aria-label="tt('Chrome DevTools')"
          class="absolute inset-0 block size-full outline-none"
          @pointerdown="toolsCanvas?.setPointerCapture($event.pointerId)"
          @mousedown.prevent="inspector.mouse('down', $event)"
          @mouseup="inspector.mouse('up', $event)"
          @mousemove="inspector.onMove"
          @wheel.prevent="inspector.onWheel"
          @contextmenu.prevent
          @keydown="inspector.onKey('down', $event)"
          @keyup="inspector.onKey('up', $event)"
          @paste.prevent="inspector.onPaste"
        />
        <div
          class="absolute left-0 top-0 size-full"
          :style="pageStyle"
        >
          <canvas
            ref="canvas"
            tabindex="0"
            :aria-label="tt('Page')"
            class="block size-full outline-none"
            @mousedown.prevent="mouse('down', $event)"
            @mouseup="mouse('up', $event)"
            @mousemove="onMove"
            @wheel.prevent="onWheel"
            @contextmenu.prevent
            @keydown="onKey('down', $event)"
            @keyup="onKey('up', $event)"
            @paste.prevent="onPaste"
          />
          <div
            v-if="target"
            aria-hidden="true"
            class="pointer-events-none absolute outline-2 outline-offset-2 outline-accent"
            :style="target"
          />
        </div>
      </div>

      <UiEmpty
        v-if="remote"
        variant="panel"
        tone="muted"
        :title="tt('This session runs on {0}; its browser opens there.', [session.meta.deviceName || tt('another computer')])"
        class="absolute inset-0"
      />
      <UiEmpty
        v-else-if="availability && !availability.available"
        variant="panel"
        icon="globe"
        :title="tt('No browser found on this computer')"
        :description="tt('Install Chrome, Chromium, Edge or Brave, or download a private copy of Chrome for Testing for harness to use.')"
        class="absolute inset-0"
      >
        <span
          v-if="installing !== null"
          class="mt-1 flex w-[220px] items-center gap-2 text-[11.5px] text-muted tabular-nums"
        >
          <span class="h-1.5 flex-1 bg-raised"><span
            class="block h-full bg-accent"
            :style="{ width: `${Math.round(installing * 100)}%` }"
          /></span>{{ Math.round(installing * 100) }}%
        </span>
        <UiButton
          v-else-if="availability.downloadable"
          size="md"
          variant="primary"
          @click="install"
        >
          {{ tt('Download Chrome for Testing {0}', [availability.downloadVersion]) }}
        </UiButton>
      </UiEmpty>
      <UiEmpty
        v-else-if="state && blank && !dock"
        variant="panel"
        icon="globe"
        :title="tt('Browse with the agent')"
        :description="tt('Type a URL, or ask the agent to open, click and check pages. It sees this same browser, and asks before acting on a new site.')"
        class="absolute inset-0"
      />
      <div
        v-else-if="!state && !error"
        class="absolute inset-0 flex items-center justify-center"
        role="status"
        :aria-label="tt('Starting the browser')"
      >
        <UiMark :width="28" />
      </div>
    </div>
  </UiPanel>
</template>
