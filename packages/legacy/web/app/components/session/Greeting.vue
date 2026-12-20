<script setup lang="ts">
import { useGreeting } from '~/composables/session/useGreeting'

const phrase = useGreeting()
</script>

<template>
  <h2 class="m-0 px-5 pb-16 text-center text-xl font-semibold text-balance text-strong @2xl:pb-10 @2xl:text-lg @2xl:opacity-50">
    {{ phrase }}
  </h2>
</template>
