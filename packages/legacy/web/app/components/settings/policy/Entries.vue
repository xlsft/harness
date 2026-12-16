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
    v-if="!restriction || restricted"
    class="set-tile flex flex-col gap-2 p-4"
  >
    <div
      v-if="!restriction"
      class="set-label"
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
        :aria-label="tt('Add {0}', [choice.label])"
        size="md"
        @click="add(choice.id)"
      >
        <UiIcon
          name="plus"
          :size="13"
        />{{ choice.label }}
      </UiButton>
    </div>
  </div>
</template>
