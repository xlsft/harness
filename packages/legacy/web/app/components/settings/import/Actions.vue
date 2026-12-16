<script setup lang="ts">
defineProps<{
  overwriteDescription: string
  secretsDescription?: string
  secretsDisabled: boolean
  summary: string
  ready: boolean
}>()
defineEmits<{ start: [] }>()
const force = defineModel<boolean>('force', { required: true })
const secrets = defineModel<boolean>('secrets', { required: true })
</script>

<template>
  <div>
    <UiSettingsToggle
      v-model="force"
      :label="tt('Overwrite existing')"
      :description="overwriteDescription"
    />
    <UiSettingsToggle
      v-if="secretsDescription"
      v-model="secrets"
      :label="tt('Include secrets')"
      :disabled="secretsDisabled"
    >
      <template #description>
        <span :class="{ 'text-error': secrets }">{{ secretsDescription }}</span>
      </template>
    </UiSettingsToggle>
    <div class="set-row items-center">
      <span class="text-[12.5px] text-muted">{{ summary }}</span>
      <UiButton
        size="sm"
        variant="primary"
        :disabled="!ready"
        @click="$emit('start')"
      >
        {{ tt('Import') }}
      </UiButton>
    </div>
  </div>
</template>
