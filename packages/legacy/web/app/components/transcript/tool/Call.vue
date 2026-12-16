<script setup lang="ts">
import { useToolCall } from '~/composables/transcript/useToolCall'
import { imageSrc } from '~/lib/session/objects'
import type { ToolItem } from '~/lib/session/types'

// `headless`: just the body, under a row drawn by the parent (an expanded item of a ToolGroup).
const props = withDefaults(defineProps<{ tool: ToolItem, sessionId: string, headless?: boolean }>(), { headless: false })
const {
  kind, open, label, meta, mcp, body, hasBody, concrete, errorText, output, outputLines,
  commandLines, bashOutput, grep, webResults, webText,
  editor, showIn, showTarget, show, isBash, canBackground, pending, toBackground, stop
} = useToolCall(props)
const openLink = useSessionLinks()
const outsideSandbox = computed<boolean>(() => ranOutsideSandbox(props.tool))
const running = computed<boolean>(() => props.tool.status === 'running')
const failed = computed<boolean>(() => props.tool.status === 'error')
// Favicons load straight from each site (no third-party icon service); a host without one shows its letter.
const noIcon = reactive<Record<string, boolean>>({})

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
    :class="{
      'overflow-hidden border': !headless,
      'border-default': !headless && !(isBash && failed),
      'border-bad': !headless && isBash && failed,
      'border-l-2 border-l-bad': !headless && !isBash && failed
    }"
  >
    <div
      v-if="!headless"
      class="flex items-center gap-[9px] text-[12.5px] text-muted"
      :class="hasBody && 'border-b border-default'"
    >
      <component
        :is="isBash ? 'button' : 'div'"
        :type="isBash ? 'button' : undefined"
        class="flex min-w-0 flex-1 items-center gap-[9px] py-[7px] pl-3 text-left last:pr-3"
        :class="isBash && 'focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-accent'"
        :aria-expanded="isBash ? open : undefined"
        @click="isBash && (open = !open)"
      >
        <UiIcon
          :name="isBash && !running ? 'term' : toolIcon(tool)"
          :spin="running"
          :class="{ 'text-accent': running, 'text-bad': failed }"
        />
        <template v-if="isBash">
          <span class="shrink-0">{{ tt('Bash') }}</span>
          <span class="min-w-0 truncate">
            <span
              v-if="label.verb"
              :class="failed ? 'mr-1 text-bad' : 'mr-1'"
            >{{ label.verb }}</span><span class="text-strong">{{ label.text }}</span>
          </span>
          <UiIcon
            name="right"
            :size="11"
            class="shrink-0 transition-transform"
            :class="open && 'rotate-90'"
          />
        </template>
        <template v-else-if="mcp">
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
          v-if="isBash && outsideSandbox"
          class="shrink-0 text-[11px] text-warn"
          :title="tt('This command ran outside the sandbox, with your approval')"
        >{{ tt('outside sandbox') }}</span>
        <span
          class="shrink-0 text-[11px]"
          :class="meta.cls === 'diff' ? '' : meta.cls"
        >{{ meta.text }}</span>
      </component>
      <template v-if="running">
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
      <UiButton
        v-else-if="showTarget"
        class="mr-3"
        :title="editor ? tt('Open in the editor') : tt('Open in the {0} pane', [showIn])"
        @click="show(showTarget)"
      >
        {{ tt('Open') }}
      </UiButton>
      <TranscriptToolOutputToggle
        v-else-if="kind === 'output' && output"
        v-model="open"
        class="mr-3"
      />
    </div>

    <!-- Under a row that shows the model's label: the call itself -->
    <p
      v-if="concrete"
      class="m-0 truncate bg-surface px-3 pt-[7px] pb-[3px] font-mono text-[12px] text-muted last:pb-[7px] select-text"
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
      <span class="min-w-0 whitespace-pre-wrap select-text">{{ errorText.charAt(0).toUpperCase() + errorText.slice(1) }}</span>
    </p>

    <TranscriptToolOutput
      v-else-if="body === 'bash' || body === 'output'"
      :lines="isBash ? commandLines : outputLines"
      :running="running"
      :command="isBash"
      :class="isBash && 'whitespace-pre-wrap'"
    >
      <template v-if="isBash">
        <span
          v-for="block in bashOutput"
          :key="block.tone"
          :class="block.tone"
        >{{ '\n' }}{{ block.text }}</span>
      </template>
    </TranscriptToolOutput>

    <!-- grep matches -->
    <div
      v-else-if="body === 'grep'"
      class="max-h-80 overflow-y-auto bg-surface py-1.5 text-[12px] leading-[1.65]"
    >
      <template
        v-for="(f, i) in grep.groups"
        :key="i"
      >
        <div
          class="px-3 text-strong select-all"
          :class="i > 0 ? 'pt-1' : ''"
        >
          {{ f.file }}
        </div>
        <div
          v-for="(line, j) in f.lines"
          :key="j"
          class="flex gap-3 overflow-hidden px-3 font-mono whitespace-pre"
        >
          <span class="w-[22px] text-right text-dimmed">{{ line.number }}</span>
          <span class="select-text"><template
            v-for="(part, k) in line.parts"
            :key="k"
          ><span
            v-if="k"
            class="bg-accent text-on-accent"
          >{{ grep.pattern }}</span>{{ part }}</template></span>
        </div>
      </template>
      <!-- No match lines: file names only (files_with_matches, count), or nothing found -->
      <template v-if="!grep.groups.length">
        <div
          v-for="line in grep.plain"
          :key="line"
          class="truncate px-3 font-mono text-toned select-text"
        >
          {{ line }}
        </div>
        <p
          v-if="!grep.plain.length && !running"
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
        class="m-0 line-clamp-6 px-1.5 py-[3px] font-mono whitespace-pre-wrap text-toned select-text"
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
          v-if="!noIcon[r.host]"
          :src="`https://${r.host}/favicon.ico`"
          alt=""
          width="16"
          height="16"
          loading="lazy"
          referrerpolicy="no-referrer"
          class="size-4 shrink-0 bg-raised object-contain"
          @error="noIcon[r.host] = true"
        >
        <span
          v-else
          class="flex size-4 shrink-0 items-center justify-center bg-raised text-[10px] text-strong"
        >{{ r.host[0]?.toUpperCase() ?? '?' }}</span>
        <span class="min-w-0 truncate text-strong group-hover:underline">{{ r.title }}</span><span class="shrink-0 text-muted group-hover:text-toned">{{ r.host }}</span>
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
