<script setup lang="ts">
defineProps<{ label: string }>()
</script>

<template>
  <UiButton
    size="md"
    class="shrink-0"
  >
    <UiIcon
      name="plus"
      :size="13"
    />
    {{ label }}
  </UiButton>
</template>
