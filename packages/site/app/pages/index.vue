<script setup lang="ts">
const { tt } = useLanguage()

useSeoMeta({
  title: () => tt('Harness — Open-source coding agent for any model'),
  description: () => tt('Choose your AI model and run coding agents on your machine. Connect the macOS app to your own Harness server or one your team runs.')
})
</script>

<template>
  <div>
    <LayoutHeader />
    <main>
      <HomeHero />
      <HomeFeatures />
      <HomeInstall />
    </main>
    <footer class="gutter flex flex-wrap items-center justify-between gap-4 border-t border-line py-8 text-sm text-mutedcopy">
      <a class="nav" href="https://cv.xlsft.com/en/projects/harness">© xlsft</a>
      <a class="nav" href="https://github.com/xlsft/harness/blob/main/LICENSE">{{ tt('MIT License') }}</a>
    </footer>
  </div>
</template>
