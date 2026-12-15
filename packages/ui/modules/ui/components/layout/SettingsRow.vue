<script setup lang="ts">
const props = defineProps<{
  label: string
  description?: string
  for?: string
  variant?: 'default' | 'wide'
}>()
</script>

<template>
  <div class="set-row">
    <component
      :is="props.for ? 'label' : 'div'"
      :for="props.for"
      class="set-label"
      :class="{ 'min-w-0 flex-1': variant === 'wide' }"
    >
      <span>{{ label }}</span>
      <slot name="description">
        <span
          v-if="description"
          class="set-desc"
        >{{ description }}</span>
      </slot>
    </component>
    <slot />
  </div>
</template>
