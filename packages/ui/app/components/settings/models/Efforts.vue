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
    class="flex gap-0.5 text-[11px]"
    :class="{ 'flex-wrap items-center border-b border-default px-2.5 py-1 last:border-b-0': heading }"
  >
    <span
      v-if="heading"
      class="mr-1.5 text-muted"
    >{{ heading }}</span>
    <button
      v-for="level in choices"
      :key="level ?? ''"
      type="button"
      :role="multiple ? 'switch' : 'radio'"
      :aria-checked="checked(level)"
      :disabled="disabled"
      class="border px-1.5 py-px"
      :class="checked(level) ? 'border-line bg-raised text-strong' : 'border-transparent text-muted hover:text-strong'"
      @click="level ? emit('select', level) : emit('clear')"
    >
      {{ level ?? tt('none') }}
    </button>
  </div>
</template>
