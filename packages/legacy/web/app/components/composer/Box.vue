<script setup lang="ts">
// The message box of both the session composer and the new-session screen (Composer.dc.html): the field, "+" menu,
// attachments, drop target, voice, `/` and `@` menus and the send button. What the text means is the parent's: it owns
// the draft (text, mode, files), gets `submit` and says what the screen has. `busy` is a running turn (queue and stop),
// `sending` a send under way; the #top, #instead (in place of the field) and #bottom slots sit in the same column.
import Dictation from '~/components/Dictation.vue'
import { composeArtifactDraft, resolveArtifactContext } from '~/lib/library/artifactContext'
import { useSlots } from 'vue'
import { composeAnnotations, resolveAnnotations } from '~/lib/session/annotations'
import { useDraftImagesStore } from '~/stores/draftImages.store'
import { composerFile } from '~/utils/composer'
import { useAnnotationsStore } from '~/stores/annotations.store'
import { useComposerDictation } from '~/composables/composer/useComposerDictation'
import { useComposerField } from '~/composables/composer/useComposerField'
import type { ComposerFile, ComposerMode, ComposerPreset, MenuOption } from '~/utils/composer'
import { useFolderMention } from '~/composables/composer/useFolderMention'

const props = withDefaults(defineProps<{
  sessionId?: string
  commands: MenuOption[]
  // The rows of the @ menu for what follows the @.
  suggest: (query: string) => Promise<MenuOption[]>
  placeholder: string
  // Where "Add folder" starts and what its mentions are relative to; '' for none.
  cwd: string
  textOnly?: boolean
  queueable?: boolean
  allowAttachments?: boolean
  blocked?: boolean
  busy?: boolean
  sending?: boolean
  planMode?: boolean
  hasShell?: boolean
  hasMemory?: boolean
  error?: boolean
  sendLabel?: string
  // What the slash menu says with no commands.
  noCommands?: string
  preset?: ComposerPreset
}>(), { sendLabel: 'Send', noCommands: undefined, preset: undefined })
const emit = defineEmits<{ submit: [], stop: [], retry: [] }>()
const draft = defineModel<string>('text', { required: true })
const mode = defineModel<ComposerMode>('mode', { default: 'normal' })
const files = defineModel<ComposerFile[]>('files', { required: true })
const suggestion = defineModel<string>('suggestion', { default: '' })
const images = props.sessionId ? useDraftImagesStore() : undefined
const annotations = props.sessionId ? useAnnotationsStore() : undefined
const selection = computed<ReturnType<typeof resolveAnnotations>>(() => annotations && mode.value === 'normal'
  ? resolveAnnotations(draft.value)
  : { notes: [], body: draft.value })
const context = computed<ReturnType<typeof resolveArtifactContext>>(() => (!props.textOnly || props.queueable) && mode.value === 'normal'
  ? resolveArtifactContext(selection.value.body)
  : { cards: [], body: selection.value.body })
const text = computed<string>({
  get: () => context.value.body,
  set: (body) => { draft.value = composeAnnotations(selection.value.notes, props.textOnly && !props.queueable ? body : composeArtifactDraft(context.value.cards, body)) }
})
function removeContext(index: number) {
  draft.value = composeAnnotations(selection.value.notes, composeArtifactDraft(context.value.cards.filter((_, i) => i !== index), text.value))
  focusEnd()
}
const {
  input, focused, focusEnd, onInput, onKeydown, send, canSend, hasContent, dragging, previewing, attachments,
  hasText, showSuggestion, menu, menuIndex, options, pick, acceptSuggestion
} = useComposerField(props, { text, mode, files, suggestion, hasContext: () => !!context.value.cards.length || !!selection.value.notes.length }, () => emit('submit'))
const { recording, transcribing, canRecord, elapsed, waveform, methods: voice } = useComposerDictation(text, send, props.preset?.recording)
const slots = useSlots()
watch([() => props.sessionId, mode, input], ([session, current, field], _, cleanup) => {
  if (!session || !annotations || !field || current !== 'normal') return
  cleanup(annotations.bind({
    session,
    read: () => selection.value.notes,
    write: (notes) => { draft.value = composeAnnotations(notes, selection.value.body) },
    focus: focusEnd
  }))
}, { flush: 'post' })
watch([() => props.sessionId, mode, input, () => props.sending], ([session, current, field, sending], _, cleanup) => {
  if ((props.textOnly && !props.allowAttachments) || !session || !images || !field || current !== 'normal' || sending) return
  cleanup(images.bind(session, (file) => {
    files.value = [...files.value, composerFile(file)]
    focusEnd()
  }))
}, { flush: 'post' })
const drop = {
  reset() {
    dragging.value = 0
  },
  leave(event: DragEvent) {
    if (!event.relatedTarget) drop.reset()
  },
  handle(event: DragEvent) {
    const data = event.dataTransfer
    if (!data || (!data.types.includes('Files') && !data.files.length)) return
    event.preventDefault()
    if ((props.textOnly && !props.allowAttachments) || slots.instead || props.sending || mode.value !== 'normal' || previewing.value) {
      data.dropEffect = 'none'
      drop.reset()
      return
    }
    if (event.type === 'drop') {
      attachments.drop(event)
      focusEnd()
      return
    }
    data.dropEffect = 'copy'
    dragging.value = Math.max(1, Array.from(data.items).filter(item => item.kind === 'file').length)
  }
}

onMounted(() => {
  window.addEventListener('dragenter', drop.handle, true)
  window.addEventListener('dragover', drop.handle, true)
  window.addEventListener('drop', drop.handle, true)
  window.addEventListener('dragleave', drop.leave, true)
  window.addEventListener('dragend', drop.reset)
  window.addEventListener('blur', drop.reset)
})
onBeforeUnmount(() => {
  window.removeEventListener('dragenter', drop.handle, true)
  window.removeEventListener('dragover', drop.handle, true)
  window.removeEventListener('drop', drop.handle, true)
  window.removeEventListener('dragleave', drop.leave, true)
  window.removeEventListener('dragend', drop.reset)
  window.removeEventListener('blur', drop.reset)
})
defineExpose({ focusEnd })

// The "+" menu: attach files, mention a folder, start a slash command, or a shell command.
const plusOpen = ref<boolean>(false)
const { browsingFolder, chooseFolder, mentionFolder } = useFolderMention(() => props.cwd, text, focusEnd)
async function plus(action: 'files' | 'folder' | 'slash' | 'shell') {
  plusOpen.value = false
  if (action === 'files') fileInput.value?.click()
  else if (action === 'folder') await chooseFolder()
  else {
    mode.value = action === 'slash' ? 'normal' : 'shell'
    if (action === 'slash') text.value = '/'
    focusEnd()
  }
}
defineShortcuts({ meta_u: () => (props.textOnly && !props.allowAttachments) || props.sending || previewing.value || plus('files') })
const fileInput = ref<HTMLInputElement | null>(null)

const multiline = computed(() => text.value.includes('\n'))
const submitLabel = computed<string>(() => {
  if (props.busy) return tt('Queue')
  return mode.value === 'shell' ? tt('Run') : props.sendLabel
})
const fieldPlaceholder = computed(() => {
  if (showSuggestion.value) return ''
  if (transcribing.value) return 'Transcribing…'
  if (mode.value === 'shell') return 'Run a command'
  if (mode.value === 'memory') return 'Something to remember'
  return props.placeholder
})

const frame = computed(() => {
  if (props.error) return 'border-bad'
  if (mode.value === 'shell') return 'border-orange'
  if (mode.value === 'memory') return 'border-pink'
  if (recording.value) return 'border-bad'
  if (props.planMode && !props.busy) return 'border-cyan'
  if (menu.value || (focused.value && hasText.value)) return 'border-accent'
  return 'border-accented'
})

// Quote lines of the text ("> …"), drawn under the field.
const quoteLines = computed(() => text.value.split('\n').map((l) => {
  const mark = l.match(/^>\s?/)?.[0] ?? ''
  return { text: l, quote: !!mark, mark }
}))
const hasQuotes = computed(() => mode.value === 'normal' && quoteLines.value.some(l => l.quote))
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <slot name="top" />

    <!-- menus -->
    <ComposerMenus
      v-if="menu"
      :kind="menu"
      :options="options"
      :active="menuIndex"
      :empty="noCommands"
      @pick="pick"
      @hover="menuIndex = $event"
    />

    <!-- in place of the field: offline, ended -->
    <slot
      v-if="$slots.instead"
      name="instead"
    />

    <!-- drop target -->
    <div
      v-else-if="dragging"
      class="flex min-h-[88px] flex-col items-center justify-center gap-1.5 border border-dashed border-accent bg-accent/8 text-[12.5px] text-strong"
    >
      <UiIcon
        name="upload"
        :size="20"
        class="text-accent"
      />
      {{ dragging > 1 ? tt('Drop {0} files to attach', [dragging]) : tt('Drop files to attach') }}<span class="text-[11px] text-muted">{{ tt('images, PDFs and text files') }}</span>
    </div>

    <!-- voice recording -->
    <Dictation
      v-else-if="recording"
      :elapsed="elapsed"
      :waveform="waveform"
      @cancel="voice.stop('cancel')"
      @insert="voice.stop('insert')"
    >
      <UiIconButton
        icon="up"
        :label="tt('Send')"
        :tooltip="tt('Send what you said')"
        variant="primary"
        @click="voice.stop('send')"
      />
    </Dictation>

    <!-- input -->
    <div
      v-else
      class="border bg-surface"
      :class="frame"
    >
      <div
        v-if="selection.notes.length"
        class="flex max-h-40 flex-wrap gap-2 overflow-auto p-2 pb-0"
      >
        <UiButton
          v-for="(note, index) in selection.notes"
          :key="index"
          size="md"
          class="min-w-0 max-w-64 shrink! items-start! bg-raised text-left focus-visible:outline-accent active:bg-hover"
          :title="note.quote"
          @click="annotations?.open(index, $event.currentTarget)"
        >
          <UiAnnotationCard
            v-bind="note"
            :index="index"
            :multiple="selection.notes.length > 1"
          />
        </UiButton>
      </div>
      <div
        v-if="context.cards.length"
        class="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto px-2 pt-2"
      >
        <ArtifactsContext
          v-for="(card, index) in context.cards"
          :key="index"
          :card="card"
          removable
          @remove="removeContext(index)"
        />
      </div>
      <div
        v-if="files.length"
        class="flex flex-wrap gap-1.5 px-2 pt-2"
      >
        <ComposerAttachmentThumb
          v-for="(f, i) in files"
          :key="i"
          :file="f"
          :url="attachments.thumbnail(f)"
          :covered="!!previewing"
          @open="previewing = f"
          @remove="attachments.remove(i)"
        />
      </div>
      <div
        class="flex gap-1 px-2"
        :class="multiline ? 'items-end py-2' : 'min-h-[42px] items-center'"
        :style="!files.length && !multiline ? { minHeight: '42px' } : undefined"
      >
        <span
          v-if="mode === 'shell'"
          :title="tt('Shell command')"
          :aria-label="tt('Shell command')"
          class="flex items-center border border-orange px-[3px] py-px text-[11px] text-orange"
        ><UiIcon
          name="term"
          :size="12"
        /></span>
        <span
          v-else-if="mode === 'memory'"
          class="flex items-center gap-1 border border-pink px-[5px] text-[11px] text-pink"
        ><UiIcon
          name="hash"
          :size="12"
        />{{ tt('memory') }}</span>
        <span
          v-else-if="planMode && !busy"
          class="border border-cyan px-[5px] text-[11px] text-cyan"
        >{{ tt('plan') }}</span>
        <UiMenu
          v-else-if="!textOnly || allowAttachments"
          v-model:open="plusOpen"
          :label="tt('Add')"
          side="top"
          align="start"
        >
          <template #trigger>
            <UiIconButton
              icon="plus"
              :label="tt('Add')"
            />
          </template>
          <UiMenuItem
            :disabled="sending"
            icon="attach"
            kbd="meta+u"
            @click="plus('files')"
          >
            {{ tt('Add files or photos') }}
          </UiMenuItem>
          <UiMenuItem
            v-if="!textOnly"
            icon="folder"
            @click="plus('folder')"
          >
            {{ tt('Add folder') }}
          </UiMenuItem>
          <UiMenuItem
            v-if="!textOnly || commands.length"
            icon="slash"
            @click="plus('slash')"
          >
            {{ tt('Slash commands') }}
          </UiMenuItem>
          <UiMenuItem
            v-if="hasShell && !context.cards.length && !selection.notes.length"
            icon="term"
            @click="plus('shell')"
          >
            {{ tt('Execute shell') }}
          </UiMenuItem>
        </UiMenu>
        <input
          ref="fileInput"
          type="file"
          multiple
          class="hidden"
          @change="attachments.pick"
        >
        <div class="relative grid max-h-[167px] min-w-0 flex-1 grid-cols-1 overflow-y-auto overscroll-y-none">
          <!-- The mirror sizes the grid row without collapsing the editor during input. -->
          <div
            :class="{ invisible: !hasQuotes }"
            aria-hidden="true"
            class="pointer-events-none col-start-1 row-start-1 py-[3px] leading-[1.6] break-words whitespace-pre-wrap text-strong"
          >
            <template v-if="!hasQuotes">
              {{ text + '\u200b' }}
            </template>
            <span
              v-for="(l, i) in hasQuotes ? quoteLines : []"
              :key="i"
              :class="l.quote && 'text-muted shadow-[inset_2px_0_0_var(--color-accent)]'"
            ><span
              v-if="l.mark"
              class="text-transparent"
            >{{ l.mark }}</span>{{ l.text.slice(l.mark.length) + (i < quoteLines.length - 1 ? '\n' : '\u200b') }}</span>
          </div>
          <div
            v-if="showSuggestion"
            class="pointer-events-none col-start-1 row-start-1 flex min-w-0 items-center gap-1 py-[3px] leading-[1.6]"
          >
            <span
              aria-hidden="true"
              class="min-w-0 flex-1 truncate text-muted"
            >{{ suggestion }}</span>
            <UiIconButton
              icon="right"
              :label="tt('Insert suggestion')"
              :tooltip="tt('Insert suggestion (Tab or ArrowRight)')"
              :size="24"
              :icon-size="13"
              class="pointer-events-auto"
              @click="acceptSuggestion"
            />
          </div>
          <textarea
            ref="input"
            :value="text"
            rows="1"
            :placeholder="fieldPlaceholder"
            :aria-label="tt('Message')"
            class="col-start-1 row-start-1 min-h-0 min-w-0 resize-none self-stretch overflow-hidden bg-transparent py-[3px] leading-[1.6] outline-none placeholder:truncate placeholder:text-muted"
            :class="[hasQuotes ? 'text-transparent caret-(--color-strong) selection:bg-accent/40 selection:text-strong' : menu === 'slash' ? 'text-accent' : 'text-strong']"
            :readonly="textOnly && sending"
            @input="onInput"
            @keydown="onKeydown"
            @paste="(!textOnly || (allowAttachments && !sending)) && attachments.paste($event)"
            @focus="focused = true"
            @blur="focused = false"
          />
        </div>
        <template v-if="error">
          <button
            type="button"
            class="flex items-center gap-1.5 border border-bad px-2.5 py-1 text-[12px] text-strong"
            @click="emit('retry')"
          >
            <UiIcon
              name="retry"
              :size="13"
            />{{ tt('Retry') }}
          </button>
        </template>
        <template v-else>
          <UiIconButton
            v-if="!multiline && !busy && mode === 'normal'"
            icon="mic"
            :label="tt('Voice')"
            :disabled="!canRecord"
            @click="voice.start"
          />
          <UiIconButton
            v-if="!busy || ((!textOnly || queueable) && hasContent)"
            :icon="sending ? 'loading' : 'up'"
            :label="submitLabel"
            variant="primary"
            :class="!busy && { 'enabled:bg-orange! enabled:text-black!': mode === 'shell', 'enabled:bg-pink!': mode === 'memory' }"
            :disabled="!canSend"
            :spin="sending"
            @click="send"
          />
          <UiIconButton
            v-if="busy"
            icon="stop"
            :label="tt('Stop')"
            :tooltip="textOnly ? tt('Stop') : tt('Stop this turn. Agents keep running: stop them in the Agents pane')"
            :icon-size="13"
            white
            @click="emit('stop')"
          />
        </template>
      </div>
    </div>

    <slot name="bottom" />

    <EnvironmentDirectoryPicker
      v-if="!textOnly"
      v-model:open="browsingFolder"
      :start="cwd"
      @pick="mentionFolder"
    />

    <ComposerAttachmentPreview
      v-if="previewing?.file"
      :file="previewing.file"
      :url="attachments.thumbnail(previewing) ?? ''"
      @close="attachments.closePreview()"
      @save="attachments.closePreview"
    />
  </div>
</template>
