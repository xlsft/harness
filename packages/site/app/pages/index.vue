<script setup lang="ts">
const { tt } = useLanguage()

useSeoMeta({
  title: () => tt('Harness — Your own cloud for AI agents'),
  description: () => tt('Free, open-source infrastructure for agentic development. Host cloud sessions, artifacts and team projects on your hardware with your choice of inference.')
})
</script>

<template>
  <div>
    <LayoutHeader />
    <main>
      <HomeHero />
      <HomeWorkspace />
      <HomeModels />
      <HomeInstall />
      <HomeTeams />
    </main>
    <footer class="gutter flex flex-wrap items-center justify-between gap-4 border-t border-line py-8 text-sm text-mutedcopy">
      <a class="nav" href="https://cv.xlsft.com/en/projects/harness">© xlsft</a>
      <a class="nav" href="https://github.com/xlsft/harness/blob/main/LICENSE">{{ tt('MIT License') }}</a>
    </footer>
  </div>
</template>
