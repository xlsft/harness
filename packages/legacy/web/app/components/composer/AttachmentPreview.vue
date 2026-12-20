<script setup lang="ts">
import { useAttachmentEditor } from '~/composables/composer/useAttachmentEditor'
import type { Tool } from '~/lib/session/annotate'
import type { AnnotationMenu } from './AnnotationToolbar.vue'

const props = defineProps<{ file: File, url: string, annotate?: boolean, initial?: { tool: Tool, color: string, stroke: number } }>()
const emit = defineEmits<{ close: [], save: [file: File] }>()
const toast = useToast()
const {
  stage, canvas, textInput, tool, color, stroke, size, fit, scale, textSize, textBox, dirty, saving, ...editor
} = useAttachmentEditor(props)
const state = ref<{ closing?: boolean, asking?: boolean, menu?: AnnotationMenu }>({})

const methods = {
  onDown(event: PointerEvent) {
    if (event.button !== 0) return
    if (textBox.value) return editor.commitText()
    state.value.menu = undefined
    editor.start(event)
  },
  onTextKey(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    editor.commitText()
  },
  closeBackground() {
    if (!editing.value) state.value.closing = true
  },
  requestClose() {
    editor.commitText()
    if (dirty.value) state.value.asking = true
    else state.value.closing = true
  },
  async save() {
    const file = await editor.save()
    if (state.value.closing) return
    if (file === null) {
      toast.add({ title: tt('Could not save the image'), description: tt('It is too large for this window to draw.'), color: 'error' })
    } else if (file) emit('save', file)
  },
  dismiss() {
    if (state.value.asking) state.value.asking = undefined
    else if (textBox.value) textBox.value = undefined
    else if (state.value.menu) state.value.menu = undefined
    else methods.requestClose()
  },
  onKey(e: KeyboardEvent) {
    if (!editing.value || state.value.asking || textBox.value || e.shiftKey) return
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
    e.preventDefault()
    e.stopPropagation()
    editor.undo()
  }
}

const editing = computed<boolean>(() => !!tool.value || dirty.value || !!textBox.value)
const cursor = computed<string>(() => {
  if (!tool.value) return ''
  return tool.value === 'text' ? 'cursor-text' : 'cursor-crosshair'
})
const textRows = computed<string[]>(() => (textBox.value?.value ?? '').split('\n'))

watch([() => props.file, () => props.url], () => {
  state.value = {}
  tool.value = props.initial?.tool ?? (props.annotate ? 'pen' : null)
  if (props.initial) {
    color.value = props.initial.color
    stroke.value = props.initial.stroke
  }
}, { immediate: true })
</script>

<template>
  <UiModal
    :open="!state.closing"
    :label="file.name"
    placement="fullscreen"
    appear
    @after-leave="emit('close')"
    @dismiss="methods.dismiss"
    @click.self="methods.closeBackground"
    @keydown="methods.onKey"
  >
    <div
      class="flex min-h-0 flex-1 p-10"
      @click.self="methods.closeBackground"
    >
      <div
        ref="stage"
        class="flex size-full min-h-0 min-w-0 items-center justify-center"
        @click.self="methods.closeBackground"
      >
        <div
          v-if="fit"
          class="relative shrink-0"
          :style="{ width: `${fit.width}px`, height: `${fit.height}px` }"
        >
          <canvas
            v-if="editing"
            ref="canvas"
            :width="size.width"
            :height="size.height"
            class="block size-full touch-none"
            :class="cursor"
            @mousedown.prevent
            @pointerdown="methods.onDown"
            @pointermove="editor.move"
            @pointerup="editor.finish"
            @pointercancel="editor.finish"
          />
          <img
            v-else
            :src="url"
            :alt="file.name"
            class="block size-full"
          >
          <textarea
            v-if="textBox"
            ref="textInput"
            v-model="textBox.value"
            :aria-label="tt('Text on the image')"
            :rows="textRows.length"
            :cols="Math.max(8, ...textRows.map(l => l.length + 1))"
            class="absolute resize-none overflow-hidden bg-transparent p-0 leading-[1.25] whitespace-pre outline-1 outline-white/60 outline-dashed"
            :style="{ left: `${textBox.at.x / scale}px`, top: `${textBox.at.y / scale}px`, fontSize: `${textSize / scale}px`, color }"
            @keydown="methods.onTextKey"
            @blur="editor.commitText"
          />
        </div>
      </div>
    </div>

    <ComposerAnnotationToolbar
      v-model:tool="tool"
      v-model:color="color"
      v-model:stroke="stroke"
      v-model:menu="state.menu"
    >
      <UiButton
        variant="primary"
        size="md"
        :disabled="!dirty || saving"
        @click="methods.save"
      >
        {{ tt('Save') }}
      </UiButton>
      <UiButton
        size="md"
        @click="methods.requestClose"
      >
        {{ tt('Close') }}
      </UiButton>
    </ComposerAnnotationToolbar>

    <UiIconButton
      icon="close"
      :label="tt('Close')"
      :size="30"
      class="absolute top-3 right-3"
      @click="methods.requestClose"
    />
    <div
      v-if="state.asking"
      class="absolute inset-0 flex items-center justify-center bg-black/50"
    >
      <div
        role="alertdialog"
        :aria-label="tt('Discard your changes?')"
        class="flex w-80 max-w-full flex-col overflow-hidden rounded-panel border border-line-strong bg-default text-xs"
      >
        <p class="dialog-body m-0 text-sm font-medium text-strong">
          {{ tt('Discard your changes to this image?') }}
        </p>
        <div class="dialog-actions">
          <UiButton
            size="md"
            @click="state.asking = undefined"
          >
            {{ tt('Keep editing') }}
          </UiButton>
          <UiButton
            size="md"
            tone="danger"
            @click="state.closing = true"
          >
            {{ tt('Discard') }}
          </UiButton>
        </div>
      </div>
    </div>
  </UiModal>
</template>
