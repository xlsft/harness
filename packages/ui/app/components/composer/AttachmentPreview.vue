<script setup lang="ts">
import { useAttachmentEditor } from '~/composables/composer/useAttachmentEditor'
import { COLORS, STROKES, type ShapeKind } from '~/lib/session/annotate'

const props = defineProps<{ file: File, url: string }>()
const emit = defineEmits<{ close: [], save: [file: File] }>()
// False plays the closing animation; the parent hears close once it has finished.
const shown = ref(true)
const toast = useToast()

const SHAPES: { tool: ShapeKind | 'step', label: string }[] = [
  { tool: 'line', label: tt('Line') },
  { tool: 'arrow', label: tt('Arrow') },
  { tool: 'rect', label: tt('Rectangle') },
  { tool: 'ellipse', label: tt('Ellipse') },
  { tool: 'step', label: tt('Step') },
  { tool: 'redact', label: tt('Redact') }
]

const {
  stage, canvas, textInput, tool, color, stroke, size, fit, scale, textSize, textBox, dirty, saving, ...editor
} = useAttachmentEditor(props)
const editing = ref<boolean>(false)
const lastShape = ref<ShapeKind | 'step'>('arrow')
const menu = ref<'' | 'shape' | 'color' | 'stroke'>('')
const asking = ref<boolean>(false)
const isShape = computed<boolean>(() => SHAPES.some(s => s.tool === tool.value))
const textRows = computed<string[]>(() => (textBox.value?.value ?? '').split('\n'))

function onDown(event: PointerEvent) {
  if (event.button !== 0) return
  if (textBox.value) return editor.commitText()
  menu.value = ''
  editor.start(event)
}

function onTextKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  editor.commitText()
}

function requestClose() {
  editor.commitText()
  if (dirty.value) asking.value = true
  else shown.value = false
}

async function save() {
  const file = await editor.save()
  if (file === null) {
    toast.add({ title: tt('Could not save the image'), description: tt('It is too large for this window to draw.'), color: 'error' })
  } else if (file) emit('save', file)
}

function dismiss() {
  if (asking.value) asking.value = false
  else if (textBox.value) textBox.value = undefined
  else if (menu.value) menu.value = ''
  else requestClose()
}

function onKey(e: KeyboardEvent) {
  if (!editing.value || asking.value || textBox.value || e.shiftKey) return
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
  e.preventDefault()
  e.stopPropagation()
  editor.undo()
}

const TOOL_BTN = 'flex size-[30px] shrink-0 items-center justify-center hover:text-highlighted'
const toolLook = (on: boolean) => on ? 'bg-raised text-strong' : 'text-muted'
</script>

<template>
  <UiModal
    :open="shown"
    :label="file.name"
    placement="fullscreen"
    appear
    @after-leave="emit('close')"
    @dismiss="dismiss"
    @click.self="!editing && (shown = false)"
    @keydown="onKey"
  >
    <div
      class="flex min-h-0 flex-1 p-10"
      @click.self="!editing && (shown = false)"
    >
      <div
        ref="stage"
        class="flex size-full min-h-0 min-w-0 items-center justify-center"
        @click.self="!editing && (shown = false)"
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
            :class="tool ? (tool === 'text' ? 'cursor-text' : 'cursor-crosshair') : ''"
            @mousedown.prevent
            @pointerdown="onDown"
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
            @keydown="onTextKey"
            @blur="editor.commitText"
          />
        </div>
      </div>
    </div>

    <div
      v-if="editing"
      role="toolbar"
      :aria-label="tt('Edit the image')"
      class="flex shrink-0 justify-center px-4 pb-3"
    >
      <div class="flex items-center gap-1 border border-accented bg-surface p-1">
        <UiIconButton
          icon="edit"
          :label="tt('Pencil')"
          :size="30"
          :pressed="tool === 'pen'"
          @click="tool = tool === 'pen' ? null : 'pen'"
        />

        <UiMenu
          :open="menu === 'shape'"
          :portal="false"
          :label="tt('Shapes')"
          side="top"
          align="center"
          size="sm"
          @update:open="menu = $event ? 'shape' : ''"
        >
          <template #trigger>
            <button
              type="button"
              :aria-label="tt('Shapes')"
              :title="tt('Shapes')"
              :class="[TOOL_BTN, toolLook(isShape)]"
            >
              <ComposerAnnotateGlyph :tool="isShape ? tool as typeof lastShape : lastShape" />
            </button>
          </template>
          <UiMenuItem
            v-for="s in SHAPES"
            :key="s.tool"
            role="menuitemradio"
            :checked="tool === s.tool"
            reserve
            @click="tool = s.tool; lastShape = s.tool; menu = ''"
          >
            <ComposerAnnotateGlyph :tool="s.tool" />{{ s.label }}
          </UiMenuItem>
        </UiMenu>

        <button
          type="button"
          :aria-label="tt('Text')"
          :title="tt('Text')"
          :aria-pressed="tool === 'text'"
          :class="[TOOL_BTN, toolLook(tool === 'text')]"
          @click="tool = 'text'"
        >
          <ComposerAnnotateGlyph tool="text" />
        </button>

        <UiMenu
          :open="menu === 'color'"
          :portal="false"
          :label="tt('Colour')"
          side="top"
          align="center"
          size="sm"
          @update:open="menu = $event ? 'color' : ''"
        >
          <template #trigger>
            <button
              type="button"
              :aria-label="tt('Colour')"
              :title="tt('Colour')"
              :class="[TOOL_BTN, 'text-muted']"
            >
              <span
                class="size-4 rounded-chip outline-1 outline-line-strong"
                :style="{ background: color }"
              />
            </button>
          </template>
          <UiMenuItem
            v-for="c in COLORS"
            :key="c.value"
            role="menuitemradio"
            :checked="color === c.value"
            reserve
            @click="color = c.value; menu = ''"
          >
            <span
              class="size-3.5 rounded-chip outline-1 outline-line-strong"
              :style="{ background: c.value }"
            />{{ c.name }}
          </UiMenuItem>
        </UiMenu>

        <UiMenu
          :open="menu === 'stroke'"
          :portal="false"
          :label="tt('Thickness')"
          side="top"
          align="center"
          size="sm"
          @update:open="menu = $event ? 'stroke' : ''"
        >
          <template #trigger>
            <button
              type="button"
              :aria-label="tt('Thickness')"
              :title="tt('Thickness')"
              :class="[TOOL_BTN, 'text-muted']"
            >
              <span
                class="block w-4 rounded-chip bg-current"
                :style="{ height: `${Math.min(STROKES[stroke]!, 10)}px` }"
              />
            </button>
          </template>
          <UiMenuItem
            v-for="(w, i) in STROKES"
            :key="w"
            role="menuitemradio"
            :aria-label="`${w} pixels`"
            :checked="stroke === i"
            reserve
            @click="stroke = i; menu = ''"
          >
            <span
              class="block w-12 rounded-chip bg-current"
              :style="{ height: `${w}px` }"
            />
          </UiMenuItem>
        </UiMenu>

        <span class="mx-1 h-4 w-px bg-line" />
        <UiButton
          variant="primary"
          size="md"
          :disabled="!dirty || saving"
          @click="save"
        >
          {{ tt('Save') }}
        </UiButton>
        <UiButton
          size="md"
          @click="requestClose"
        >
          {{ tt('Close') }}
        </UiButton>
      </div>
    </div>

    <UiIconButton
      icon="close"
      :label="tt('Close')"
      :size="30"
      class="absolute top-3 right-3"
      @click="requestClose"
    />
    <UiIconButton
      v-if="!editing"
      icon="edit"
      :label="tt('Edit')"
      :size="30"
      class="absolute top-[50px] right-3"
      @click="editing = true"
    />

    <div
      v-if="asking"
      class="absolute inset-0 flex items-center justify-center bg-black/50"
    >
      <div
        role="alertdialog"
        :aria-label="tt('Discard your changes?')"
        class="flex w-[320px] flex-col gap-3 border border-accented bg-surface p-4 text-[12.5px]"
      >
        <p class="m-0 text-strong">
          {{ tt('Discard your changes to this image?') }}
        </p>
        <div class="flex justify-end gap-2">
          <UiButton
            size="md"
            @click="asking = false"
          >
            {{ tt('Keep editing') }}
          </UiButton>
          <UiButton
            size="md"
            tone="danger"
            @click="shown = false"
          >
            {{ tt('Discard') }}
          </UiButton>
        </div>
      </div>
    </div>
  </UiModal>
</template>
