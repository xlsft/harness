<script setup lang="ts">
import { useToolCall } from '~/composables/transcript/useToolCall'
import { imageSrc } from '~/lib/session/objects'
import type { ToolItem } from '~/lib/session/types'

// `headless`: just the body, under a row drawn by the parent (an expanded item of a ToolGroup).
const props = withDefaults(defineProps<{ tool: ToolItem, sessionId: string, headless?: boolean }>(), { headless: false })
const {
  kind, open, label, meta, mcp, body, hasBody, concrete, errorText, output, outputLines, webResults, webText,
  editor, showIn, showTarget, show, isBash, canBackground, pending, toBackground, stop
} = useToolCall(props)
const openLink = useSessionLinks()
const t = computed(() => props.tool)
const command = computed(() => String(t.value.input.command ?? ''))
const commandLines = computed(() => highlightCode(command.value, 'bash'))
// Bash moved to (or started in) the background: the note the agent got, shown under the command.
const backgroundNote = computed(() => {
  const b = t.value.background
  if (!b) return ''
  const sent = String(t.value.output ?? '').trim()
  if (sent.includes(b.taskId)) return sent
  const why = { user: 'Moved to the background by you', queued_message: 'Moved to the background so your message could be delivered', agent: 'Started in the background by the agent', auto: 'Moved to the background after its timeout' }[b.reason]
  return `${why}. Background task ${b.taskId}.`
})
const cwdNote = computed(() => bashCwdNote(t.value))
const outsideSandbox = computed(() => ranOutsideSandbox(t.value))
const sandboxDenied = computed(() => bashSandboxDenied(t.value))
// The command's own output (without the notes when the result is just the notes).
const bashOutput = computed(() => {
  const text = outputLines.value.map(l => l.map(tk => tk.t).join('')).join('\n')
  const s = withoutCwdNote(withoutCwdNote(text, sandboxDenied.value.note), cwdNote.value)
  return backgroundNote.value && s.trim() === backgroundNote.value ? '' : s
})
const grep = computed(() => {
  const text = String(t.value.result?.content ?? t.value.output ?? '')
  const files: { file: string, lines: { n: string, text: string }[] }[] = []
  for (const line of text.split('\n')) {
    const m = line.match(/^(.+?):(\d+):(.*)$/)
    if (!m) continue
    let f = files[files.length - 1]
    if (!f || f.file !== m[1]) {
      f = { file: m[1]!, lines: [] }
      files.push(f)
    }
    f.lines.push({ n: m[2]!, text: m[3]! })
  }
  return files
})

// Grep output without file:line:text matches: its lines as they are, minus the "no matches" message.
const grepPlain = computed(() => String(t.value.result?.content ?? t.value.output ?? '').split('\n').map(l => l.trim())
  .filter(l => l && !/^no (matches|files) found/i.test(l)))

function marks(text: string) {
  const p = String(t.value.input.pattern ?? '')
  if (!p) return [{ t: text, m: false }]
  return text.split(new RegExp(`(${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`)).map((s, i) => ({ t: s, m: i % 2 === 1 }))
}

// Favicons load straight from each site (no third-party icon service); a host without one shows its letter.
const noIcon = reactive<Record<string, boolean>>({})

const host = (url: string) => url.replace(/^https?:\/\//, '').split('/')[0]
const { open: openImage } = useImageViewer()
</script>

<template>
  <TranscriptToolAgent
    v-if="kind === 'agent'"
    :tool="tool"
    :session-id="sessionId"
  />

  <DiffView
    v-else-if="kind === 'diff'"
    :path="tool.name === 'NotebookEdit' ? `${toolTarget(tool)} · ${notebookCellLabel(tool)}` : toolTarget(tool)"
    :hunks="patchOf(tool)"
    :verb="tool.name === 'Write' ? 'Write' : 'Edit'"
    capped
  />

  <!-- Headless with nothing to show renders nothing, so the group drops the empty body and its border. -->
  <div
    v-else-if="!headless || hasBody"
    :class="headless ? '' : isBash ? ['overflow-hidden border', tool.status === 'error' ? 'border-bad' : 'border-default'] : ['overflow-hidden border border-default', tool.status === 'error' ? 'border-l-2 border-l-bad' : '']"
  >
    <!-- Bash: what it does, folded to that row once done -->
    <div
      v-if="!headless && isBash"
      class="flex items-center gap-[9px] text-[12.5px] text-muted"
      :class="hasBody && 'border-b border-default'"
    >
      <button
        type="button"
        class="flex min-w-0 flex-1 items-center gap-[9px] py-[7px] pl-3 text-left last:pr-3 focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-accent"
        :aria-expanded="open"
        @click="open = !open"
      >
        <UiIcon
          :name="tool.status === 'running' ? 'loading' : 'term'"
          :spin="tool.status === 'running'"
          :class="tool.status === 'running' ? 'text-accent' : tool.status === 'error' ? 'text-bad' : ''"
        />
        <span class="shrink-0">{{ tt('Bash') }}</span>
        <span class="min-w-0 truncate">
          <span
            v-if="label.verb"
            :class="tool.status === 'error' ? 'mr-1 text-bad' : 'mr-1'"
          >{{ label.verb }}</span><span class="text-strong">{{ label.text }}</span>
        </span>
        <UiIcon
          name="right"
          :size="11"
          class="shrink-0 transition-transform"
          :class="open && 'rotate-90'"
        />
        <span class="flex-1" />
        <span
          v-if="outsideSandbox"
          class="shrink-0 text-[11px] text-warn"
          :title="tt('This command ran outside the sandbox, with your approval')"
        >{{ tt('outside sandbox') }}</span>
        <span
          class="shrink-0 text-[11px]"
          :class="meta.cls === 'diff' ? '' : meta.cls"
        >{{ meta.text }}</span>
      </button>
      <template v-if="tool.status === 'running'">
        <UiButton
          v-if="canBackground"
          :disabled="pending"
          :title="tt('Keep it running as a background task and let the agent go on')"
          @click.stop="toBackground"
        >
          {{ tt('Run in background') }}
        </UiButton>
        <UiButton
          class="mr-3"
          @click.stop="stop"
        >
          {{ tt('Stop') }}
        </UiButton>
      </template>
    </div>
    <div
      v-else-if="!headless"
      class="flex items-center gap-[9px] px-3 py-[7px] text-[12.5px] text-muted"
      :class="hasBody ? 'border-b border-default' : ''"
    >
      <UiIcon
        :name="toolIcon(tool)"
        :spin="tool.status === 'running'"
        :class="tool.status === 'running' ? 'text-accent' : tool.status === 'error' ? 'text-bad' : ''"
      />
      <template v-if="mcp">
        <span class="border border-default px-[5px] text-[11px]">{{ mcp.server }}</span><span class="text-strong">{{ mcp.tool }}</span>
      </template>
      <template v-else>
        {{ tool.name }}<span class="min-w-0 truncate text-strong">{{ toolTarget(tool) }}</span>
        <template v-if="tool.name === 'Grep' && tool.input.path">
          {{ tt('in {0}', [tool.input.path]) }}
        </template>
      </template>
      <span class="flex-1" />
      <span
        class="shrink-0 text-[11px]"
        :class="meta.cls === 'diff' ? '' : meta.cls"
      >{{ meta.text }}</span>
      <UiButton
        v-if="tool.status === 'running'"
        @click="stop"
      >
        {{ tt('Stop') }}
      </UiButton>
      <UiButton
        v-else-if="showTarget"
        :title="editor ? tt('Open in the editor') : tt('Open in the {0} pane', [showIn])"
        @click="show(showTarget)"
      >
        {{ tt('Open') }}
      </UiButton>
      <TranscriptToolOutputToggle
        v-else-if="kind === 'output' && output"
        v-model="open"
      />
    </div>

    <!-- Under a row that shows the model's label: the call itself -->
    <p
      v-if="concrete"
      class="m-0 truncate bg-surface px-3 pt-[7px] pb-[3px] font-mono text-[12px] text-muted last:pb-[7px]"
      :title="concrete"
    >
      {{ concrete }}
    </p>

    <!-- Show under a group's row: the Open button -->
    <div
      v-if="body === 'show' && showTarget"
      class="flex items-center gap-2 px-3 py-[7px] text-[12px] text-muted"
    >
      <span class="min-w-0 flex-1 truncate">{{ tt('{0} pane', [showIn]) }}</span>
      <UiButton @click="show(showTarget)">
        {{ tt('Open') }}
      </UiButton>
    </div>

    <!-- error of a tool other than Bash (Bash shows its errors in its own output): the message, readable -->
    <p
      v-else-if="body === 'error'"
      class="m-0 flex max-h-80 items-start gap-2 overflow-auto bg-surface px-3 py-2 text-[12.5px] leading-[1.6] text-bad"
    >
      <UiIcon
        name="alert"
        :size="14"
        class="mt-[3px] shrink-0"
      />
      <span class="min-w-0 whitespace-pre-wrap">{{ errorText.charAt(0).toUpperCase() + errorText.slice(1) }}</span>
    </p>

    <!-- Bash: the whole command, then its output, dimmed -->
    <pre
      v-else-if="body === 'bash'"
      class="m-0 max-h-80 overflow-auto bg-surface px-3 py-[9px] text-[12px] leading-[1.6] whitespace-pre-wrap"
    ><span class="text-muted select-none">$ </span><template
v-for="(line, i) in commandLines"
:key="'c' + i"
><span
v-for="(tk, j) in line"
:key="j"
:style="{ color: tk.c }"
>{{ tk.t }}</span><template v-if="i < commandLines.length - 1">{{ '\n' }}</template></template><template v-if="bashOutput.trim()">{{ '\n' }}<span :class="tool.status === 'error' ? 'text-bad/80' : 'text-muted'">{{ bashOutput }}</span></template><template v-if="backgroundNote">{{ '\n' }}<span class="text-dimmed italic">{{ backgroundNote }}</span></template><template v-if="cwdNote">{{ '\n' }}<span class="text-dimmed">{{ cwdNote }}</span></template><template v-if="sandboxDenied.summary">{{ '\n' }}<span class="text-warn">{{ sandboxDenied.summary }}</span></template><span
      v-if="tool.status === 'running'"
      class="h-caret ml-0.5 bg-graphite-200"
    /></pre>

    <!-- bash output -->
    <TranscriptToolOutput
      v-else-if="body === 'output'"
      :lines="outputLines"
      :running="tool.status === 'running'"
    />

    <!-- grep matches -->
    <div
      v-else-if="body === 'grep'"
      class="max-h-80 overflow-y-auto bg-surface py-1.5 text-[12px] leading-[1.65]"
    >
      <template
        v-for="(f, i) in grep"
        :key="f.file"
      >
        <div
          class="px-3 text-strong"
          :class="i > 0 ? 'pt-1' : ''"
        >
          {{ f.file }}
        </div>
        <div
          v-for="l in f.lines"
          :key="l.n"
          class="flex gap-3 overflow-hidden px-3 font-mono whitespace-pre"
        >
          <span class="w-[22px] text-right text-dimmed">{{ l.n }}</span>
          <span><template
            v-for="(p, k) in marks(l.text)"
            :key="k"
          ><span
            v-if="p.m"
            class="bg-accent text-on-accent"
          >{{ p.t }}</span><template v-else>{{ p.t }}</template></template></span>
        </div>
      </template>
      <!-- No match lines: file names only (files_with_matches, count), or nothing found -->
      <template v-if="!grep.length">
        <div
          v-for="line in grepPlain"
          :key="line"
          class="truncate px-3 font-mono text-toned"
        >
          {{ line }}
        </div>
        <p
          v-if="!grepPlain.length && tool.status !== 'running'"
          class="m-0 px-3 text-muted"
        >
          {{ tt('Nothing found') }}
        </p>
      </template>
    </div>

    <!-- web results -->
    <div
      v-else-if="body === 'web'"
      class="flex max-h-80 flex-col gap-px overflow-y-auto bg-surface px-1.5 py-1 text-[12px]"
    >
      <!-- WebFetch: the answer from the page (no result list) -->
      <p
        v-if="!webResults.length && webText"
        class="m-0 line-clamp-6 px-1.5 py-[3px] font-mono whitespace-pre-wrap text-toned"
      >
        {{ webText }}
      </p>
      <a
        v-for="r in webResults"
        :key="r.url"
        :href="r.url"
        target="_blank"
        rel="noopener"
        class="group flex min-w-0 items-center gap-2 px-1.5 py-[3px] text-toned hover:bg-raised"
        @click="openLink($event, r.url)"
      >
        <img
          v-if="!noIcon[host(r.url) ?? '']"
          :src="`https://${host(r.url)}/favicon.ico`"
          alt=""
          width="16"
          height="16"
          loading="lazy"
          referrerpolicy="no-referrer"
          class="size-4 shrink-0 bg-raised object-contain"
          @error="noIcon[host(r.url) ?? ''] = true"
        >
        <span
          v-else
          class="flex size-4 shrink-0 items-center justify-center bg-raised text-[10px] text-strong"
        >{{ (host(r.url) ?? '?')[0]!.toUpperCase() }}</span>
        <span class="min-w-0 truncate text-strong group-hover:underline">{{ r.title }}</span><span class="shrink-0 text-muted group-hover:text-toned">{{ host(r.url) }}</span>
      </a>
    </div>

    <!-- MCP input / output -->
    <div
      v-else-if="body === 'mcp'"
      class="grid max-h-80 grid-cols-2 overflow-y-auto bg-surface text-[11.5px] leading-[1.6]"
    >
      <div
        v-for="side in (['input', 'output'] as const)"
        :key="side"
        class="min-w-0 px-3 py-2"
        :class="side === 'input' && 'border-r border-default'"
      >
        <div class="pb-1 text-muted">
          {{ side === 'input' ? tt('Input') : tt('Output') }}
        </div>
        <div
          v-if="side === 'output' && tool.progress"
          class="flex items-center gap-2 pb-1 text-muted"
          role="status"
        >
          <span class="min-w-0 flex-1 truncate">{{ tool.progress.message || tt('Working…') }}</span>
          <span
            v-if="tool.progress.total > 0"
            class="tabular-nums"
          >{{ Math.round((tool.progress.progress / tool.progress.total) * 100) }}%</span>
        </div>
        <pre class="m-0 whitespace-pre-wrap text-toned"><span
          v-for="(tk, j) in highlightJson(side === 'input' ? tool.input : tool.result ?? tool.output)"
          :key="j"
          :style="{ color: tk.c }"
        >{{ tk.t }}</span></pre>
      </div>
    </div>

    <!-- images the tool returned: what the agent saw -->
    <div
      v-if="tool.images?.length"
      class="flex flex-col gap-1.5 border-t border-default bg-surface p-2"
    >
      <button
        v-for="(img, i) in tool.images"
        :key="i"
        type="button"
        :aria-label="tt('Open image')"
        class="self-start"
        @click.stop="openImage(imageSrc(img))"
      >
        <img
          :src="imageSrc(img)"
          :alt="tt('What the tool returned')"
          class="max-h-[420px] max-w-full border border-default object-contain"
        >
      </button>
    </div>
  </div>
</template>
