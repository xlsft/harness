<script setup lang="ts">
// Plain element: markdown typography lives in the `md-body` utility (main.css).
defineProps<{ href?: string, target?: string }>()
const openLink = useSessionLinks()
</script>

<template>
  <a
    :href="href"
    :target="target"
    @click="openLink($event, href)"
  ><slot /></a>
</template>
