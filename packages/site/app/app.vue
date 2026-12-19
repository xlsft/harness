<script setup lang="ts">
const { language } = useLanguage()

useHead({ htmlAttrs: { lang: language } })
</script>

<template>
  <UApp>
    <NuxtPage />
  </UApp>
</template>
