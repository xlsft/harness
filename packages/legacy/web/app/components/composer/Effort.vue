<script setup lang="ts">
import type { EffortLevel } from '~/utils/composer'
import { resolveLevelLabel } from '~~/modules/ui/utils/levels'

const props = defineProps<{
  label: string
  value: string
  levels: EffortLevel[]
  recommended?: string
  compact?: boolean
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ pick: [level: string] }>()

const EFFORT_PARTICLES = 26

function pick(event: Event) {
  const level = props.levels[(event.target as HTMLInputElement).valueAsNumber]
  if (level && level.id !== props.value) emit('pick', level.id)
}

const selected = computed<ReturnType<typeof resolveLevelLabel>>(() => resolveLevelLabel(props.levels, props.value, props.recommended))
const index = computed<number>(() => Math.max(0, props.levels.findIndex(level => level.id === props.value)))
const last = computed<number>(() => props.levels.length - 1)
</script>

<template>
  <UiPicker
    v-model:open="open"
    layout="custom"
    class="max-sm:hidden"
    :class="!compact && '@max-[560px]:hidden'"
    :compact="compact"
    :label="label"
    :value="selected.label"
  >
    <div
      v-if="levels.length"
      class="flex w-88 max-w-screen flex-col gap-3 p-4 text-xs"
    >
      <div class="flex items-baseline justify-between gap-2 text-muted">
        <span>{{ label }}</span>
        <span class="min-w-0 text-right wrap-anywhere">
          <span class="text-strong">{{ selected.label }}</span>
          <span v-if="selected.recommended"> {{ tt('· Recommended') }}</span>
        </span>
      </div>
      <div class="effort-track relative flex items-center">
        <div
          aria-hidden="true"
          class="h-8 w-full bg-line"
        >
          <div
            class="relative h-full overflow-hidden bg-accent"
            :style="{ width: `calc((100% - var(--thumb)) * ${last > 0 ? index / last : 0} + var(--thumb) / 2)` }"
          >
            <div
              v-if="last > 0 && index === last"
              class="effort-flow absolute inset-0 motion-reduce:hidden"
            >
              <span
                v-for="i in EFFORT_PARTICLES"
                :key="i"
                class="effort-particle absolute rounded-full bg-white"
                :style="{
                  top: 10 + i * 47 % 78 + '%',
                  width: 1 + i * 7 % 11 / 5 + 'px',
                  animationDuration: 1.8 + i * 13 % 32 / 10 + 's',
                  animationDelay: -i * 1.37 + 's'
                }"
              />
            </div>
          </div>
        </div>
        <input
          type="range"
          min="0"
          :max="last"
          :value="index"
          :disabled="last === 0"
          :aria-label="label"
          :aria-valuetext="selected.recommended ? selected.label + ' ' + tt('· Recommended') : selected.label"
          class="effort-range absolute inset-0 m-0 h-full w-full cursor-grab appearance-none border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent active:cursor-grabbing disabled:cursor-default"
          @input="pick"
        >
      </div>
    </div>
  </UiPicker>
</template>
