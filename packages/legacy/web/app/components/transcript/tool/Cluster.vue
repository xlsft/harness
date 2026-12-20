<script setup lang="ts">
import { workMenu } from '~/composables/files/useWorkMenu'
import TranscriptToolDescription from './Description.vue'
// Tool calls in a row (one or more), with what the model said between them, folded into one line: the current action and
// the time while it runs, what was done once it is over. Open, a list: a row per call (expands into its card) and a
// line per remark (expands in place). Ctrl+O (verbose) opens them all.
import { imageSrc } from '~/lib/session/objects'
import type { ToolItem } from '~/lib/session/types'
import type { ClusterEntry } from '~/lib/session/transcript'

const props = defineProps<{ entries: ClusterEntry[], sessionId: string }>()
const now = useNow()
const open = ref<boolean>(false)
const notes = ref<Record<string, boolean>>({})

const tools = computed(() => props.entries.flatMap(e => e.kind === 'tool' ? [e.tool] : []))
// The last image the group's tools returned: shown on the line, it opens the viewer.
const lastImage = computed(() => {
  const img = tools.value.flatMap(t => t.images ?? []).at(-1)
  return img && imageSrc(img)
})
const { open: openImage } = useImageViewer()
const current = computed(() => tools.value.findLast(t => t.status === 'running'))
const failed = computed(() => tools.value.filter(t => t.status === 'error').length)

function action(t: ToolItem) {
  if (t.name === 'Bash') {
    const l = bashLabel(t)
    return l.verb ? `${l.verb} ${l.text}` : l.text
  }
  return `${t.name} ${toolLabel(t)}`.trim()
}

const BROWSER_TOOLS_LIST = ['BrowserNavigate', 'BrowserSnapshot', 'BrowserClick', 'BrowserType', 'BrowserKey', 'BrowserScroll', 'BrowserScreenshot', 'BrowserEval', 'BrowserTabs', 'BrowserConsole', 'BrowserNetwork', 'BrowserWait']
const COMPUTER_TOOLS_LIST = ['ComputerApps', 'ComputerAccess', 'ComputerScreenshot', 'ComputerClick', 'ComputerDrag', 'ComputerScroll', 'ComputerType', 'ComputerKey', 'ComputerActivate', 'ComputerFind', 'ComputerMenu', 'ComputerBatch']
const SIMULATOR_TOOLS_LIST = ['SimulatorList', 'SimulatorBoot', 'SimulatorInstall', 'SimulatorLaunch', 'SimulatorScreenshot', 'SimulatorTap', 'SimulatorSwipe', 'SimulatorType', 'SimulatorButton']
const GROUPS: { names: string[], one: string, many: (n: number) => string }[] = [
  { names: ['Bash'], one: 'ran a command', many: n => `ran ${n} commands` },
  { names: ['Read', 'DocumentRead'], one: 'read a file', many: n => `read ${n} files` },
  { names: ['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'DocumentEdit'], one: 'edited a file', many: n => `edited ${n} files` },
  { names: ['ImageGeneration', 'ImageGenerate'], one: 'generated an image', many: n => `generated images ${n} times` },
  { names: ['Grep', 'Glob', 'LS'], one: 'searched once', many: n => `searched ${n} times` },
  { names: ['WebFetch', 'WebSearch'], one: 'looked up the web', many: n => `looked up the web ${n} times` },
  { names: BROWSER_TOOLS_LIST, one: 'used the browser', many: n => `took ${n} browser steps` },
  { names: COMPUTER_TOOLS_LIST, one: computerGroupLabel(1), many: computerGroupLabel },
  { names: SIMULATOR_TOOLS_LIST, one: 'used the simulator', many: n => `took ${n} simulator steps` }
]
const summary = computed(() => {
  if (tools.value.length === 1) return action(tools.value[0]!)
  const known = new Set(GROUPS.flatMap(g => g.names))
  const parts = GROUPS.flatMap((g) => {
    const n = tools.value.filter(t => g.names.includes(t.name)).length
    return n ? [n === 1 ? g.one : g.many(n)] : []
  })
  const other = tools.value.filter(t => !known.has(t.name)).length
  if (other) parts.push(other === 1 ? 'used a tool' : `used ${other} tools`)
  const s = parts.join(', ')
  return s.charAt(0).toUpperCase() + s.slice(1)
})
const time = computed(() => {
  if (current.value) return formatDuration(now.value - Math.min(...tools.value.map(t => t.startedAt || now.value)))
  return formatDuration(tools.value.reduce((n, t) => n + (t.durationMs || 0), 0))
})
</script>

<template>
  <div
    class="flex flex-col gap-2"
    @contextmenu="workMenu.tool($event, tools)"
  >
    <div class="flex min-w-0 items-center gap-3">
      <button
        type="button"
        class="flex min-w-0 items-center gap-[9px] rounded-none text-left text-[12.5px] text-muted hover:text-toned"
        :aria-expanded="open"
        @click="open = !open"
      >
        <TranscriptToolDescription
          :class="{ 'text-bad': !current && failed > 0 && tools.length === 1 }"
          :text="current ? action(current) : summary"
          :running="!!current"
        />
        <span
          v-if="!current && failed && tools.length > 1"
          class="shrink-0 text-bad"
        >{{ tt('{0} failed', [failed]) }}</span>
        <span class="shrink-0 text-[11px] tabular-nums">{{ time }}</span>
        <UiIcon
          name="right"
          :size="11"
          class="shrink-0 transition-transform"
          :class="open && 'rotate-90'"
        />
      </button>
      <button
        v-if="lastImage"
        type="button"
        :aria-label="tt('Open image')"
        class="-my-1 shrink-0"
        @click="openImage(lastImage)"
      >
        <img
          :src="lastImage"
          alt=""
          class="h-7 w-12 border border-default object-cover"
        >
      </button>
    </div>
    <div
      v-if="open"
      class="overflow-hidden border border-default"
    >
      <template
        v-for="(e, i) in entries"
        :key="e.key"
      >
        <TranscriptToolRow
          v-if="e.kind === 'tool'"
          :tool="e.tool"
          :session-id="sessionId"
          :first="i === 0"
        />
        <template v-else>
          <button
            type="button"
            class="flex w-full items-center gap-[9px] rounded-none px-3 py-[7px] text-left text-[12.5px] text-muted hover:bg-hover"
            :class="i > 0 && 'border-t border-default'"
            :aria-expanded="!!notes[e.key]"
            @click="notes[e.key] = !notes[e.key]"
          >
            <span
              class="min-w-0 flex-1 truncate"
              :class="e.thinking && 'italic'"
            >{{ e.text.replace(/\s+/g, ' ') }}</span>
            <UiIcon
              name="right"
              :size="11"
              class="shrink-0 transition-transform"
              :class="notes[e.key] && 'rotate-90'"
            />
          </button>
          <div
            v-if="notes[e.key]"
            class="border-t border-default bg-surface px-3 py-2 text-[13px]"
          >
            <MarkdownBlock
              chat
              :text="e.text"
              :class="e.thinking && 'whitespace-pre-wrap wrap-anywhere'"
            />
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
