<script setup lang="ts">
import latin from '@fontsource-variable/cascadia-code/files/cascadia-code-latin-wght-normal.woff2?url'
import cyrillic from '@fontsource-variable/cascadia-code/files/cascadia-code-cyrillic-wght-normal.woff2?url'

const { language, initialize } = useLanguage()

onMounted(initialize)
useHead(() => ({
  htmlAttrs: { lang: language.value },
  link: (language.value === 'ru' ? [latin, cyrillic] : [latin]).map(href => ({
    rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: 'anonymous' as const, href
  }))
}))
</script>

<template>
  <UApp :toaster="null">
    <NuxtPage />
  </UApp>
</template>
