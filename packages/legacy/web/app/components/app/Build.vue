<script setup lang="ts">
const dev = import.meta.dev
</script>

<template>
  <span
    v-if="dev"
    class="inline-flex shrink-0 items-center rounded-chip border border-warn px-1.5 text-[10.5px] leading-[16px] text-warn"
  >{{ tt('Dev build') }}</span>
</template>
