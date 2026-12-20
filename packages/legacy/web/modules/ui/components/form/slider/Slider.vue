<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ label: string, min: number, max: number, valueText?: string, ticks?: number }>()
const model = defineModel<number>({ required: true })
const share = computed<number>(() => props.max > props.min ? (model.value - props.min) / (props.max - props.min) : 0)
const marks = computed<number[]>(() => {
  const range = props.max - props.min
  if (!props.ticks || range <= 0) return []
  const step = Math.ceil(range / props.ticks)
  return Array.from({ length: Math.floor(range / step) + 1 }, (_, index) => index * step / range)
})
</script>

<template>
  <div class="relative h-3.5 touch-none overflow-hidden rounded-control bg-line has-focus-visible:outline has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
    <!-- Fill up to the thumb's right edge. -->
    <div
      class="absolute inset-y-0 left-0 rounded-control bg-accent transition-[width] duration-150"
      :style="{ width: `calc((100% - 14px) * ${share} + 14px)` }"
    />
    <span
      v-for="(mark, index) in marks"
      :key="mark"
      aria-hidden="true"
      class="absolute top-1/2 w-px -translate-x-1/2 -translate-y-1/2 opacity-45"
      :class="[mark < share ? 'bg-on-accent' : 'bg-strong', index % 4 ? 'h-1.5' : 'h-2.5']"
      :style="{ left: `calc((100% - 14px) * ${mark} + 7px)` }"
    />
    <slot />
    <span
      class="absolute inset-y-0 w-3.5 rounded-control bg-strong transition-[left] duration-150"
      :style="{ left: `calc((100% - 14px) * ${share})` }"
    />
    <input
      type="range"
      :min="min"
      :max="max"
      :value="model"
      :disabled="min === max"
      :aria-label="label"
      :aria-valuetext="valueText"
      class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      @input="model = ($event.target as HTMLInputElement).valueAsNumber"
    >
  </div>
</template>
