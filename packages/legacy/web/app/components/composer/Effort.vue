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
const maximum = computed<boolean>(() => last.value > 0 && index.value === last.value)
</script>

<template>
  <UiPicker
    v-model:open="open"
    layout="custom"
    class="max-sm:hidden"
    :class="[!compact && '@max-[560px]:hidden', maximum && 'text-accent!']"
    :compact="compact"
    :label="label"
    :value="selected.label"
  >
    <div
      v-if="levels.length"
      class="flex w-60 max-w-screen flex-col gap-2 p-2.5 text-xs"
    >
      <div class="flex items-baseline justify-between gap-2 text-muted">
        <span>{{ label }}</span>
        <span class="min-w-0 text-right wrap-anywhere">
          <span :class="maximum ? 'text-accent' : 'text-strong'">{{ selected.label }}</span>
          <span v-if="selected.recommended"> {{ tt('· Recommended') }}</span>
        </span>
      </div>
      <div class="effort-track relative flex items-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
        <div
          aria-hidden="true"
          class="pointer-events-none h-5 w-full bg-line"
        >
          <div
            class="effort-fill relative h-full bg-accent motion-safe:transition-all motion-safe:duration-200 motion-safe:ease-out"
            :style="{ width: `calc((100% - var(--thumb)) * ${last > 0 ? index / last : 0} + var(--thumb) / 2)` }"
          >
            <Transition
              enter-active-class="motion-safe:transition-opacity motion-safe:duration-200"
              leave-active-class="motion-safe:transition-opacity motion-safe:duration-150"
              enter-from-class="opacity-0"
              leave-to-class="opacity-0"
            >
              <div
                v-if="maximum"
                class="effort-flow absolute inset-0 overflow-hidden motion-reduce:hidden"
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
            </Transition>
          </div>
          <div
            class="absolute inset-x-3 inset-y-0 flex items-center justify-between transition-opacity duration-300 ease-in-out"
            :class="maximum && 'opacity-0'"
          >
            <span
              v-for="(level, i) in levels"
              :key="level.id"
              class="w-px motion-safe:transition-colors"
              :class="[
                level.id === recommended ? 'h-3.5 opacity-90' : 'h-1.5 opacity-45',
                i < index ? 'bg-on-accent' : 'bg-strong'
              ]"
            />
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
          class="effort-range absolute inset-0 m-0 h-full w-full cursor-grab appearance-none border-0 bg-transparent p-0 opacity-0 active:cursor-grabbing disabled:cursor-default"
          @input="pick"
        >
      </div>
    </div>
  </UiPicker>
</template>
