<script setup lang="ts">
// User message (User.dc.html): right-aligned bubble. Slash commands and @mentions are highlighted,
// a leading "> quote" line renders as a reply-to fragment, `queued` uses the dashed waiting style (a click takes it
// back into the composer: `edit`), `pending` (handed to the client, not read yet) a plain muted one.
import { resolveAnnotations } from '~/lib/session/annotations'
import TranscriptMessageAnnotations from './Annotations.vue'
import { resolveArtifactContext } from '~/lib/library/artifactContext'
import { resolveSlashCommand } from '~/lib/session/slashCommands'
import type { Attachment } from '~/lib/session/types'
import { imageSrc } from '~/lib/session/objects'
import { FROM_VISUAL } from '~/lib/visual'
import { FROM_PLUGIN } from '~/lib/plugins/ui'
import { highlightOutput } from '~/utils/highlight'
import { isInterruptMarker, RAN_PREFIX, taskMessage } from '~/lib/session/delivery'

const props = withDefaults(defineProps<{
  text: string
  commands?: ReadonlySet<string>
  attachments?: Attachment[]
  queued?: boolean
  pending?: boolean
}>(), { attachments: () => [], queued: false, pending: false })
const emit = defineEmits<{ edit: [] }>()

// Images show as images; a message still waiting is not in the viewer's list yet, so it opens nothing.
const images = computed(() => props.attachments.flatMap((a) => {
  const src = a.kind === 'image' ? imageSrc({ url: a.url ?? '', object: a.object }) : ''
  return src ? [{ src, name: a.name }] : []
}))
const others = computed(() => props.attachments.filter(a => a.kind !== 'image' || !imageSrc({ url: a.url ?? '', object: a.object })))
const { open: openImage } = useImageViewer()

// Review comments from the diff pane get their own card.
const task = computed<ReturnType<typeof taskMessage.resolve>>(() => props.attachments.length ? undefined : taskMessage.resolve(props.text))
const review = computed(() => parseReview(props.text))

// Sent by a code block's Run once its command finished: a quiet line, the output is in the block above.
const ran = computed(() => props.text.startsWith(RAN_PREFIX) ? props.text.slice(RAN_PREFIX.length) : '')

// The marker the client records when the user stops a turn: plain text, not a bubble.
const interrupted = computed(() => isInterruptMarker(props.text))

// Sent by a button inside a visual (harness.send): a chip instead of the "[from visual <id>]" prefix.
const fromVisual = computed(() => props.text.match(FROM_VISUAL)?.[1] ?? '')
// Sent by a plugin's pane or status-bar item (session.prompt): a chip naming the plugin, so it never reads as the user's own words.
const fromPlugin = computed(() => fromVisual.value ? '' : props.text.match(FROM_PLUGIN)?.[1] ?? '')

// The text as Markdown-style quotes ("> " lines, one block per run) and the replies between them, each reply split
// into plain text, a leading /command and @mentions.
type Part = { t: string, kind: 'text' | 'command' | 'mention' }
function partsOf(body: string): Part[] {
  const parts: Part[] = []
  const token = resolveSlashCommand(body)
  const command = token && props.commands?.has(token) ? token : ''
  if (command) parts.push({ t: command, kind: 'command' })
  const re = /@[\w./-]+/g
  let last = command.length
  let m: RegExpExecArray | null
  while ((m = re.exec(body))) {
    if (m.index > last) parts.push({ t: body.slice(last, m.index), kind: 'text' })
    parts.push({ t: m[0], kind: 'mention' })
    last = m.index + m[0].length
  }
  if (last < body.length) parts.push({ t: body.slice(last), kind: 'text' })
  return parts
}
const parsed = computed(() => {
  const text = fromVisual.value ? props.text.replace(FROM_VISUAL, '') : fromPlugin.value ? props.text.replace(FROM_PLUGIN, '') : props.text
  const { notes, body: draft } = resolveAnnotations(text)
  const { cards, body: message } = resolveArtifactContext(draft)
  const blocks: ({ kind: 'quote', text: string } | { kind: 'body', parts: Part[] })[] = []
  let quote: string[] = []
  let body: string[] = []
  const flush = () => {
    if (quote.length) blocks.push({ kind: 'quote', text: quote.join('\n') })
    const b = body.join('\n').trim()
    if (b) blocks.push({ kind: 'body', parts: partsOf(b) })
    quote = []
    body = []
  }
  for (const line of message.split('\n')) {
    const q = line.match(/^>\s?(.*)$/)
    if (q) {
      if (body.join('').trim()) flush()
      else body = []
      quote.push(q[1]!)
    } else {
      if (quote.length && !body.length) {
        blocks.push({ kind: 'quote', text: quote.join('\n') })
        quote = []
      }
      body.push(line)
    }
  }
  flush()
  return { notes, cards, blocks, rich: blocks.some(b => b.kind === 'body' && b.parts.some(p => p.kind !== 'text')) }
})
</script>

<template>
  <div class="flex flex-col items-end gap-1.5">
    <div
      v-if="images.length"
      class="flex max-w-[78%] flex-wrap justify-end gap-1.5"
    >
      <component
        :is="queued || pending ? 'span' : 'button'"
        v-for="(img, i) in images"
        :key="i"
        :type="queued || pending ? undefined : 'button'"
        :class="(queued || pending) && 'opacity-60'"
        :aria-label="queued || pending ? undefined : tt('Open {0}', [img.name])"
        @click="!queued && !pending && openImage(img.src)"
      >
        <img
          :src="img.src"
          :alt="img.name"
          class="max-h-[240px] max-w-full border border-default object-contain"
        >
      </component>
    </div>
    <TranscriptMessageMedia
      v-if="others.length"
      :files="others"
      side="right"
    />
    <div
      v-if="task"
      class="w-full min-w-0 border border-default"
    >
      <div class="flex items-center gap-2 px-3 py-2 text-xs text-muted">
        <UiIcon name="term" />
        {{ tt('Output') }} · {{ task.id }}
      </div>
      <TranscriptToolOutput
        :lines="highlightOutput(task.output)"
        :running="false"
      />
    </div>
    <button
      v-else-if="queued && (parsed.notes.length || parsed.blocks.length || parsed.cards.length)"
      type="button"
      :title="tt('Edit: back to the composer')"
      class="flex max-w-[78%] cursor-text flex-col gap-[7px] self-end border border-dashed border-accented px-3 py-[9px] text-left leading-[1.55] text-toned hover:border-accent"
      @click="emit('edit')"
    >
      <TranscriptMessageAnnotations
        v-if="parsed.notes.length"
        :notes="parsed.notes"
        :queued="queued"
      />
      <ArtifactsContext
        v-for="(card, index) in parsed.cards"
        :key="index"
        :card="card"
      />
      <template
        v-for="(b, bi) in parsed.blocks"
        :key="bi"
      >
        <span
          v-if="b.kind === 'quote'"
          class="border-l-2 border-accented pl-2.5 text-[12px] whitespace-pre-wrap text-muted select-text"
        >{{ b.text }}</span>
        <span
          v-else
          class="whitespace-pre-wrap select-text"
        ><template
          v-for="(p, i) in b.parts"
          :key="i"
        ><span
          v-if="p.kind === 'command'"
          class="border border-accent px-[5px] text-accent"
        >{{ p.t }}</span><span
          v-else-if="p.kind === 'mention'"
          class="bg-accent/15 px-1 text-accent"
        >{{ p.t }}</span><template v-else>{{ p.t }}</template></template></span>
      </template>
    </button>
    <template v-else-if="!parsed.notes.length && !parsed.blocks.length && !parsed.cards.length && attachments.length" />
    <div
      v-else-if="pending"
      class="flex max-w-[78%] flex-col gap-[7px] self-end border border-default px-3 py-[9px] leading-[1.55] text-toned"
    >
      <TranscriptMessageAnnotations
        v-if="parsed.notes.length"
        :notes="parsed.notes"
        :queued="queued"
      />
      <ArtifactsContext
        v-for="(card, index) in parsed.cards"
        :key="index"
        :card="card"
      />
      <template
        v-for="(b, bi) in parsed.blocks"
        :key="bi"
      >
        <span
          v-if="b.kind === 'quote'"
          class="border-l-2 border-accented pl-2.5 text-[12px] whitespace-pre-wrap text-muted select-text"
        >{{ b.text }}</span>
        <span
          v-else
          class="whitespace-pre-wrap select-text"
        ><template
          v-for="(p, i) in b.parts"
          :key="i"
        ><span
          v-if="p.kind === 'command'"
          class="border border-accent px-[5px] text-accent"
        >{{ p.t }}</span><span
          v-else-if="p.kind === 'mention'"
          class="bg-accent/15 px-1 text-accent"
        >{{ p.t }}</span><template v-else>{{ p.t }}</template></template></span>
      </template>
    </div>
    <span
      v-else-if="ran"
      class="inline-flex max-w-[78%] items-center gap-1.5 text-[12px] text-muted"
    >
      <UiIcon
        name="play"
        :size="12"
      />{{ tt('Ran') }} <code class="truncate font-mono text-toned">{{ ran.split('\n')[0] }}</code>
    </span>
    <span
      v-else-if="interrupted"
      class="inline-flex items-center gap-1.5 text-[12px] text-muted"
    >
      <UiIcon
        name="interrupt"
        :size="13"
      />{{ tt('Stopped') }}
    </span>
    <TranscriptMessageReview
      v-else-if="review"
      :items="review"
    />
    <div
      v-else
      class="flex max-w-[78%] flex-col gap-[7px] self-end border border-default bg-hover px-3 py-[9px] text-strong"
      :class="parsed.rich ? 'leading-[1.7]' : 'leading-[1.55]'"
    >
      <span
        v-if="fromVisual"
        class="self-start border border-accented px-[5px] text-[11.5px] text-muted"
      >{{ tt('from visual') }}</span>
      <span
        v-else-if="fromPlugin"
        class="self-start border border-accented px-[5px] text-[11.5px] text-muted"
      >{{ tt('from plugin {0}', [fromPlugin]) }}</span>
      <TranscriptMessageAnnotations
        v-if="parsed.notes.length"
        :notes="parsed.notes"
        :queued="queued"
      />
      <ArtifactsContext
        v-for="(card, index) in parsed.cards"
        :key="index"
        :card="card"
      />
      <template
        v-for="(b, bi) in parsed.blocks"
        :key="bi"
      >
        <span
          v-if="b.kind === 'quote'"
          class="border-l-2 border-accented pl-2.5 text-[12px] whitespace-pre-wrap text-muted select-text"
        >{{ b.text }}</span>
        <span
          v-else
          class="whitespace-pre-wrap select-text"
        ><template
          v-for="(p, i) in b.parts"
          :key="i"
        ><span
          v-if="p.kind === 'command'"
          class="border border-accent px-[5px] text-accent"
        >{{ p.t }}</span><span
          v-else-if="p.kind === 'mention'"
          class="bg-accent/15 px-1 text-accent"
        >{{ p.t }}</span><template v-else>{{ p.t }}</template></template></span>
      </template>
    </div>
  </div>
</template>
