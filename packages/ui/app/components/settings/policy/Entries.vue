<script setup lang="ts">
import { lines, type PolicyChoice } from '~/lib/enterprise/types'

defineProps<{
  label: string
  disabled: boolean
  choices?: PolicyChoice[]
  restriction?: string
  toggleLabel?: string
}>()
const restricted = defineModel<boolean>('restricted', { default: false })
const text = defineModel<string>({ required: true })

function add(id: string) {
  const current = lines(text.value)
  if (!current.includes(id)) text.value = [...current, id].join('\n')
}
</script>

<template>
  <UiSettingsToggle
    v-if="restriction"
    v-model="restricted"
    :label="restriction"
    :toggle-label="toggleLabel"
    :disabled="disabled"
  >
    <template #description>
      <slot />
    </template>
  </UiSettingsToggle>
  <div
    v-else-if="$slots.default"
    class="set-label mt-2"
  >
    <span>{{ label }}</span>
    <span class="set-desc"><slot /></span>
  </div>
  <template v-if="!restriction || restricted">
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
</template>
