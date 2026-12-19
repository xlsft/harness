<script setup lang="ts">
const { language, initialize } = useLanguage()

onMounted(initialize)
useHead({ htmlAttrs: { lang: language } })
</script>

<template>
  <UApp>
    <NuxtPage />
  </UApp>
</template>
