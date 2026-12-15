<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/components/layout/panel/Panel.vue'
import { useCopyText } from '~/composables/useCopyText'
import { usePanes } from '~/composables/usePanes'
import { useSessionBrowser } from '~/composables/useSessionBrowser'
import type { ViewportPreset } from '~/lib/browser/types'
import type { SessionState } from '~/lib/session/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls, menu: string }>()
const store = useSessionStore()
const toast = useToast()
const copyText = useCopyText()
const { closePane } = usePanes()
const {
  remote, connected, availability, installing, state, link, error,
  address, editing, tabs, tab, blank, takenOver, realChrome, recording, chromeAvailable,
  view, navigation, stopPhase, switchChrome, toggleRecording, start, install, go, clearData, stopBrowser
} = useSessionBrowser(() => props.session)
const { canvas, stage, frame, drawn, preset, pickViewport, mouse, onMove, onWheel, onKey, onPaste } = view
const viewportBar = ref<boolean>(false)

const PRESETS: { key: ViewportPreset, label: string }[] = [
  { key: 'custom', label: tt('Fit') },
  { key: 'tablet', label: tt('Tablet') },
  { key: 'mobile', label: tt('Phone') }
]
const tabLetter = (t: { title: string, url: string }) => (t.title || t.url.replace(/^\w+:\/\/(www\.)?/, '') || '·').charAt(0).toUpperCase()

// ── the agent ──
const action = computed(() => props.session.browserAction)
const acting = computed(() => action.value?.phase === 'started')
const target = computed(() => {
  const r = action.value?.rect
  const f = frame.value
  if (!acting.value || !r || !f) return null
  return { left: `${(r.x / f.width) * 100}%`, top: `${(r.y / f.height) * 100}%`, width: `${(r.width / f.width) * 100}%`, height: `${(r.height / f.height) * 100}%` }
})

// ── menu ──
const menuOpen = ref(props.menu === 'settings')
async function clear() {
  menuOpen.value = false
  if (await clearData()) toast.add({ title: tt('Browsing data cleared'), color: 'neutral' })
}
async function stop() {
  menuOpen.value = false
  if (await stopBrowser()) closePane('browser')
}
async function copyUrl() {
  menuOpen.value = false
  if (tab.value?.url) await copyText(tab.value.url)
}

const workspaceTabs = computed(() => tabs.value.map(item => ({
  value: item.id,
  title: item.url,
  label: item.title || item.url || tt('New tab'),
  item
})))
</script>

<template>
  <UiPanel
    :label="tt('Browser')"
    :controls="controls"
    :close-label="tt('Close browser')"
    :add-label="state ? tt('New browser tab') : undefined"
    @add="navigation.newTab()"
  >
    <template #tabs>
      <UiTabs
        v-slot="{ tab: entry }"
        :model-value="tab?.id"
        :label="tt('Browser tabs')"
        :tabs="workspaceTabs"
        variant="workspace"
        @update:model-value="navigation.switchTab($event)"
        @close="navigation.closeTab($event)"
      >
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
        <span class="truncate">{{ entry.label }}</span>
        <span
          v-if="entry.item.consoleErrors"
          class="shrink-0 text-[10.5px] text-bad"
          :title="`${entry.item.consoleErrors} console errors`"
        >{{ entry.item.consoleErrors }}</span>
      </UiTabs>
    </template>
    <template #actions>
      <UiMenu
        v-model:open="menuOpen"
        :label="tt('Browser settings')"
      >
        <UiMenuItem
          :disabled="!tab?.url"
          @click="copyUrl"
        >
          {{ tt('Copy page address') }}
        </UiMenuItem>
        <UiMenuItem @click="clear">
          {{ tt('Clear browsing data') }}
        </UiMenuItem>
        <div class="my-1 h-px bg-line-strong" />
        <UiMenuItem
          danger
          :disabled="stopPhase === 'pending'"
          @click="stop"
        >
          {{ tt('Stop browser') }}
        </UiMenuItem>
      </UiMenu>
    </template>

    <div class="flex h-[44px] shrink-0 items-center gap-1 border-b border-line px-2">
      <UiIconButton
        :size="30"
        icon="arrow-left"
        :label="tt('Back')"
        :disabled="!tab?.canGoBack"
        @click="navigation.back()"
      />
      <UiIconButton
        :size="30"
        icon="arrow-right"
        :label="tt('Forward')"
        :disabled="!tab?.canGoForward"
        @click="navigation.forward()"
      />
      <UiIconButton
        :size="30"
        :icon="tab?.loading ? 'close' : 'reload'"
        :label="tab?.loading ? tt('Stop') : tt('Reload')"
        :disabled="!state"
        @click="navigation.reload"
      />
      <label class="flex h-[30px] min-w-0 flex-1 items-center gap-2 border border-line bg-surface px-2.5 focus-within:border-accent">
        <UiIcon
          name="globe"
          :size="13"
          class="text-muted"
        />
        <span class="sr-only">{{ tt('Address') }}</span>
        <input
          v-model="address"
          type="text"
          spellcheck="false"
          autocapitalize="off"
          autocorrect="off"
          :placeholder="tt('Type a URL')"
          class="min-w-0 flex-1 truncate bg-transparent text-[12.5px] text-strong outline-none placeholder:text-muted"
          :disabled="!state"
          @focus="editing = true"
          @blur="editing = false"
          @keydown.enter="go"
        >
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
    </div>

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
        @click="store.interrupt(session.meta.id)"
      >
        {{ tt('Stop') }}
      </UiButton>
    </div>

    <div
      v-if="viewportBar"
      class="flex shrink-0 items-center justify-center gap-1 border-b border-line px-3 py-[5px] text-[11.5px] text-muted"
    >
      <button
        v-for="p in PRESETS"
        :key="p.key"
        type="button"
        class="px-2 py-0.5 hover:text-strong"
        :class="preset === p.key && 'bg-raised text-strong'"
        @click="pickViewport(p.key)"
      >
        {{ p.label }}
      </button>
      <span
        v-if="frame"
        class="ml-2 tabular-nums"
      >{{ frame.width }} × {{ frame.height }}</span>
    </div>

    <p
      v-if="error"
      role="alert"
      class="m-0 flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-[12px] text-bad"
    >
      <span class="min-w-0 flex-1 truncate">{{ error }}</span>
      <UiButton @click="stopPhase === 'failed' ? stop() : start()">
        {{ tt('Try again') }}
      </UiButton>
    </p>
    <p
      v-else-if="link === 'reconnecting'"
      class="m-0 shrink-0 border-b border-line px-3 py-1.5 text-[12px] text-warn"
    >
      {{ tt('Reconnecting to the browser…') }}
    </p>

    <div
      ref="stage"
      class="relative flex min-h-0 flex-1 items-start justify-center overflow-hidden"
    >
      <!-- The page -->
      <div
        v-show="state && !blank && frame"
        class="relative shrink-0"
        :style="{ width: `${drawn.width}px`, height: `${drawn.height}px` }"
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

      <!-- Nothing to show yet -->
      <div
        v-if="remote"
        class="absolute inset-0 flex items-center justify-center p-6 text-center text-[12.5px] text-muted"
      >
        {{ tt('This session runs on {0}; its browser opens there.', [session.meta.deviceName || 'another computer']) }}
      </div>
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
        v-else-if="state && blank"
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
