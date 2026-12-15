<script setup lang="ts">
import type { UiSelectOption } from '../../../types'
import UiSelect from '../../form/select/Select.vue'
import UiSettingsRow from '../settings-row/SettingsRow.vue'

defineProps<{
  label: string
  selectLabel?: string
  description?: string
  options: UiSelectOption[]
  disabled?: boolean
  compact?: boolean
}>()
const value = defineModel<string>({ required: true })
</script>

<template>
  <UiSettingsRow
    :label="label"
    :description="description"
  >
    <div
      class="max-w-full shrink-0"
      :class="compact ? 'w-40' : 'w-50'"
    >
      <UiSelect
        v-model="value"
        :aria-label="selectLabel ?? label"
        :options="options"
        :disabled="disabled"
      />
    </div>
  </UiSettingsRow>
</template>
