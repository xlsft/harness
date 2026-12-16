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
  wide?: boolean
}>()
const value = defineModel<string>({ required: true })
</script>

<template>
  <UiSettingsRow
    :label="label"
    :description="description"
  >
    <div
      class="flex max-w-full shrink-0 items-center gap-2"
      :class="{ 'w-40': compact, 'w-50': !compact && !wide, 'w-60 max-sm:w-full': wide && !compact }"
    >
      <div class="min-w-0 flex-1">
        <UiSelect
          v-model="value"
          :aria-label="selectLabel ?? label"
          :options="options"
          :disabled="disabled"
        />
      </div>
      <slot name="actions" />
    </div>
  </UiSettingsRow>
</template>
