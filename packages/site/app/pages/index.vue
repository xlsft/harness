<script setup lang="ts">
const { tt } = useLanguage()

useSeoMeta({
  title: () => tt('Harness — Your workflow, unbounded.'),
  description: () => tt('Open-source coding agents with cloud sessions and automations. Any model, on your own infrastructure.')
})
</script>

<template>
  <div>
    <LayoutHeader />
    <main>
      <HomeHero />
      <HomeSessions />
      <HomeInstall />
    </main>
    <footer class="gutter flex flex-wrap items-center justify-between gap-4 border-t border-line py-8 text-sm text-mutedcopy">
      <a class="nav" href="https://cv.xlsft.com/en/projects/harness">© xlsft</a>
      <a class="nav" href="https://github.com/xlsft/harness/blob/main/LICENSE">{{ tt('MIT License') }}</a>
    </footer>
  </div>
</template>
