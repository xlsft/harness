<script setup lang="ts">
defineProps<{ description: string, disabled: boolean }>()
const include = defineModel<boolean>({ required: true })
</script>

<template>
  <UiSettingsToggle
    v-model="include"
    :label="tt('Include secrets')"
    :disabled="disabled"
  >
    <template #description>
      <span :class="{ 'text-error': include }">{{ description }}</span>
    </template>
  </UiSettingsToggle>
</template>
