<script setup lang="ts">
import UiSettingsRow from '../settings-row/SettingsRow.vue'
import UiToggle from '../../form/toggle/Toggle.vue'

defineProps<{
  label: string
  toggleLabel?: string
  description?: string
  disabled?: boolean
}>()
const value = defineModel<boolean>({ required: true })
</script>

<template>
  <UiSettingsRow
    :label="label"
    :description="description"
  >
    <template
      v-if="$slots.description"
      #description
    >
      <span class="set-desc"><slot name="description" /></span>
    </template>
    <UiToggle
      v-model="value"
      :label="toggleLabel ?? label"
      :disabled="disabled"
    />
  </UiSettingsRow>
</template>
