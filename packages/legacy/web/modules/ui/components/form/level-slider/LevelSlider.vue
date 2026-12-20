<script setup lang="ts">
import { computed } from 'vue'
import UiSlider from '../slider/Slider.vue'
import type { UiLevel } from '../../../types'
import { resolveLevelLabel } from '../../../utils/levels'

const props = defineProps<{ label: string, levels: UiLevel[], recommended?: string }>()
const model = defineModel<string>({ required: true })

function select(value: number) {
  const level = props.levels[value]
  if (level) model.value = level.id
}

const last = computed<number>(() => props.levels.length - 1)
const index = computed<number>(() => Math.max(0, props.levels.findIndex(level => level.id === model.value)))
const shown = computed(() => resolveLevelLabel(props.levels, model.value, props.recommended))
const share = (i: number) => last.value > 0 ? i / last.value : 0
</script>

<template>
  <div
    v-if="levels.length"
    class="flex w-[220px] flex-col gap-2 p-2.5"
  >
    <div class="flex items-baseline justify-between text-[11.5px]">
      <span class="text-muted">{{ label }}</span>
      <span :class="index === last && last > 0 ? 'text-accent' : 'text-strong'">{{ shown.label }}<span
        v-if="shown.recommended"
        class="text-muted"
      > {{ tt('· Recommended') }}</span></span>
    </div>
    <UiSlider
      :model-value="index"
      :min="0"
      :max="last"
      :label="label"
      :value-text="shown.recommended ? shown.label + ' ' + tt('· Recommended') : shown.label"
      @update:model-value="select"
    >
      <!-- A tick at each level, where the thumb's middle stops. -->
      <span
        v-for="(l, i) in levels"
        :key="l.id"
        aria-hidden="true"
        class="absolute top-1/2 w-px -translate-x-1/2 -translate-y-1/2"
        :class="[
          i < index ? 'bg-on-accent' : 'bg-strong',
          l.id === recommended ? 'h-2.5 opacity-90' : 'h-1.5 opacity-45'
        ]"
        :style="{ left: `calc((100% - 14px) * ${share(i)} + 7px)` }"
      />
    </UiSlider>
  </div>
</template>
