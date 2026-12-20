<script setup lang="ts">
import { COLORS, STROKES, type ShapeKind, type Tool } from '~/lib/session/annotate'

/** Popover that should close before Escape dismisses the editor. */
export type AnnotationMenu = 'shape' | 'color' | 'stroke'
type ShapeTool = ShapeKind | 'step'

const tool = defineModel<Tool | null>('tool', { required: true })
const color = defineModel<string>('color', { required: true })
const stroke = defineModel<number>('stroke', { required: true })
const menu = defineModel<AnnotationMenu>('menu')
const lastShape = ref<ShapeTool>('arrow')

const SHAPES: { tool: ShapeTool, label: string }[] = [
  { tool: 'line', label: tt('Line') },
  { tool: 'arrow', label: tt('Arrow') },
  { tool: 'rect', label: tt('Rectangle') },
  { tool: 'ellipse', label: tt('Ellipse') },
  { tool: 'step', label: tt('Step') },
  { tool: 'redact', label: tt('Redact') }
]

const TOOL_BTN = 'flex size-[30px] shrink-0 items-center justify-center hover:text-highlighted'
const resolveToolClass = (on: boolean) => on ? 'bg-raised text-strong' : 'text-muted'

const methods = {
  selectShape(shape: ShapeTool) {
    tool.value = shape
    lastShape.value = shape
    menu.value = undefined
  },
  selectColor(value: string) {
    color.value = value
    menu.value = undefined
  },
  selectStroke(index: number) {
    stroke.value = index
    menu.value = undefined
  }
}
const activeShape = computed<ShapeTool | undefined>(() => SHAPES.find(shape => shape.tool === tool.value)?.tool)
</script>

<template>
  <div
    role="toolbar"
    :aria-label="tt('Edit the image')"
    class="flex shrink-0 justify-center px-4 pb-3"
  >
    <div class="flex max-w-full flex-wrap items-center justify-center gap-1 border border-accented bg-surface p-1">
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
        @update:open="menu = $event ? 'shape' : undefined"
      >
        <template #trigger>
          <button
            type="button"
            :aria-label="tt('Shapes')"
            :title="tt('Shapes')"
            :class="[TOOL_BTN, resolveToolClass(!!activeShape)]"
          >
            <ComposerAnnotateGlyph :tool="activeShape ?? lastShape" />
          </button>
        </template>
        <UiMenuItem
          v-for="s in SHAPES"
          :key="s.tool"
          role="menuitemradio"
          :checked="tool === s.tool"
          reserve
          @click="methods.selectShape(s.tool)"
        >
          <ComposerAnnotateGlyph :tool="s.tool" />{{ s.label }}
        </UiMenuItem>
      </UiMenu>

      <button
        type="button"
        :aria-label="tt('Text')"
        :title="tt('Text')"
        :aria-pressed="tool === 'text'"
        :class="[TOOL_BTN, resolveToolClass(tool === 'text')]"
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
        @update:open="menu = $event ? 'color' : undefined"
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
          @click="methods.selectColor(c.value)"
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
        @update:open="menu = $event ? 'stroke' : undefined"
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
          @click="methods.selectStroke(i)"
        >
          <span
            class="block w-12 rounded-chip bg-current"
            :style="{ height: `${w}px` }"
          />
        </UiMenuItem>
      </UiMenu>

      <span
        v-if="$slots.default"
        class="mx-1 h-4 w-px bg-line"
      />
      <slot />
    </div>
  </div>
</template>
