<script setup lang="ts">
import { lines, type PolicyChoice } from '~/lib/enterprise/types'

defineProps<{ label: string, disabled: boolean, choices?: PolicyChoice[] }>()
const text = defineModel<string>({ required: true })

function add(id: string) {
  const current = lines(text.value)
  if (!current.includes(id)) text.value = [...current, id].join('\n')
}
</script>

<template>
  <div
    v-if="$slots.default"
    class="set-label mt-2"
  >
    <span>{{ label }}</span>
    <span class="set-desc"><slot /></span>
  </div>
  <UiTextarea
    v-model="text"
    :aria-label="label"
    :disabled="disabled"
    spellcheck="false"
  />
  <div
    v-if="!disabled && choices?.length"
    class="flex flex-wrap gap-1"
  >
    <UiButton
      v-for="choice in choices"
      :key="choice.id"
      size="xs"
      @click="add(choice.id)"
    >
      + {{ choice.label }}
    </UiButton>
  </div>
</template>
