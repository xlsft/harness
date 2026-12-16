<script setup lang="ts">
const open = defineModel<boolean>({ required: true })
</script>

<template>
  <UiIconButton
    :icon="open ? 'down' : 'right'"
    :size="24"
    :icon-size="14"
    :aria-expanded="open"
    :label="open ? tt('Collapse output') : tt('Expand output')"
    @click="open = !open"
  />
</template>
