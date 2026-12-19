<script setup lang="ts">
const { tt, language } = useLanguage()

useSiteMeta(() => ({
  path: '/',
  title: tt('Harness — Your own cloud for AI agents'),
  description: tt('Free, open-source infrastructure for agentic development. Run cloud sessions on your hardware, share artifacts and connect your preferred model.')
}))
</script>

<template>
  <div>
    <LayoutHeader />
    <main>
      <HomeHero />
      <LazyHomeWorkspace :lang="language" :hydrate-on-visible="{ rootMargin: '300px' }" />
      <LazyHomeModels :lang="language" :hydrate-on-visible="{ rootMargin: '300px' }" />
      <LazyHomeInstall :lang="language" :hydrate-on-visible="{ rootMargin: '300px' }" />
      <LazyHomeTeams :lang="language" :hydrate-on-visible="{ rootMargin: '300px' }" />
    </main>
    <footer class="gutter flex flex-wrap items-center justify-between gap-4 border-t border-line py-8 text-sm text-mutedcopy">
      <a class="nav" href="https://cv.xlsft.com/en/projects/harness">© xlsft</a>
      <a class="nav" href="https://github.com/xlsft/harness/blob/main/LICENSE">{{ tt('MIT License') }}</a>
    </footer>
  </div>
</template>
