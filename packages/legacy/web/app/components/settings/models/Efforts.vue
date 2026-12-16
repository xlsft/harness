<script setup lang="ts">
import type { EffortName } from '~/lib/session/types'

const props = defineProps<{
  label: string
  heading?: string
  levels: EffortName[]
  selected?: EffortName | EffortName[]
  allowNone?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ select: [level: EffortName], clear: [] }>()
const multiple = computed<boolean>(() => Array.isArray(props.selected))
const choices = computed(() => props.allowNone ? [...props.levels, undefined] : props.levels)

function checked(level?: EffortName) {
  return Array.isArray(props.selected) ? !!level && props.selected.includes(level) : props.selected === level
}
</script>

<template>
  <div
    :role="multiple ? 'group' : 'radiogroup'"
    :aria-label="label"
    class="flex gap-2 text-xs"
    :class="{ 'flex-wrap items-center': heading }"
  >
    <span
      v-if="heading"
      class="w-full text-muted"
    >{{ heading }}</span>
    <button
      v-for="level in choices"
      :key="level ?? ''"
      type="button"
      :role="multiple ? 'switch' : 'radio'"
      :aria-checked="checked(level)"
      :disabled="disabled"
      class="min-h-8 rounded-control border px-3 py-1 hover:bg-hover"
      :class="checked(level) ? 'border-accent bg-raised text-accent' : 'border-line bg-default text-muted hover:text-strong'"
      @click="level ? emit('select', level) : emit('clear')"
    >
      {{ level ?? tt('none') }}
    </button>
  </div>
</template>
