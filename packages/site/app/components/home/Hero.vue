<script setup lang="ts">
const { tt } = useLanguage()
</script>

<template>
  <section class="gutter relative pt-7 pb-19 lg:pt-9 lg:pb-16">
    <div class="word select-none">
      <h1 class="sr-only">Harness</h1>
      <svg aria-hidden="true" viewBox="0 0 1200 290" class="block w-full overflow-visible" fill="currentColor">
        <linearGradient id="hero-ink" gradientUnits="userSpaceOnUse" x1="0" y1="290" x2="150" y2="440">
          <stop stop-color="var(--color-ink)" />
          <stop stop-color="var(--color-azure)" />
          <stop offset=".2" stop-color="var(--color-azure)" />
          <stop offset=".2" stop-color="var(--color-ink)" />
          <stop offset=".35" stop-color="var(--color-ink)" />
          <stop offset=".35" stop-color="var(--color-azure)" />
          <stop offset="1" stop-color="var(--color-azure)" />
          <stop offset="1" stop-color="var(--color-ink)" />
          <animateTransform attributeName="gradientTransform" type="translate" from="-600 0" to="1200 0" dur="3s" repeatCount="indefinite" />
        </linearGradient>
        <text x="-7" y="265" textLength="1200" lengthAdjust="spacingAndGlyphs">harness</text>
      </svg>
    </div>
    <div class="mt-9 flex flex-col gap-7 lg:mt-12 xl:flex-row xl:items-center xl:gap-12 xl:justify-between">
      <div>
        <h2 class="text-3xl font-medium tracking-tighter text-balance sm:text-4xl 2xl:text-5xl">
          {{ tt('Your own cloud for AI agents.') }}
        </h2>
        <p class="mt-4 max-w-3xl leading-relaxed tracking-tight text-mutedcopy xl:text-lg">
          {{ tt('The toolchain you know from Claude Code or Codex, on your own server. Cloud sessions, artifacts and remote control with any model. Free and open source.') }}
        </p>
      </div>
      <div class="flex shrink-0 flex-wrap gap-3">
        <UButton to="#install" icon="i-lucide-server" class="cta bg-ink text-white hover:bg-zinc-800">
          {{ tt('Get started') }}
        </UButton>
        <HomeDownload />
      </div>
    </div>
    <img src="~/assets/svg/mascot-cat.svg" alt="" width="240" height="136" draggable="false" class="pointer-events-none absolute right-[9%] bottom-0 w-30 lg:w-48 xl:w-37.5">
  </section>
</template>
