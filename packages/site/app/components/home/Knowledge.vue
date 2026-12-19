<script setup lang="ts">
const { tt } = useLanguage()
const sources = [
  {
    name: 'Confluence',
    icon: 'i-simple-icons-confluence',
    title: () => tt('Performance targets'),
    text: () => tt('For mobile checkout, keep p95 under 500 ms. Include both median and p95 in release reports.')
  },
  {
    name: 'Linear',
    icon: 'i-simple-icons-linear',
    title: () => tt('Release checklist'),
    text: () => tt('Attach the checkout report and flag any p95 regression before rollout.')
  },
  {
    name: 'YouTrack',
    icon: 'i-simple-icons-jetbrains',
    title: () => tt('Testing on mobile'),
    text: () => tt('Measure checkout p95 on a slow mobile connection with a full cart.')
  }
]
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Find answers in team docs.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Your agent can search shared notes and read the original page in Confluence, Linear or YouTrack.') }}</p>
  </div>
  <div class="mb-5 self-start bg-zinc-900">
    <div class="flex items-center gap-3 bg-zinc-800 px-4 py-3">
      <UIcon name="i-lucide-search" class="size-5 shrink-0 text-blue-300" />
      <span class="demo-query">p95</span>
    </div>
    <div class="grid sm:grid-cols-3">
      <div class="demo-sources grid grid-cols-3 sm:grid-cols-1">
        <div
          v-for="source in sources"
          :key="source.name"
          class="flex flex-col items-center justify-center gap-1 px-1 py-3 text-xs sm:flex-row sm:justify-start sm:gap-3 sm:px-4 sm:text-sm"
        >
          <UIcon :name="source.icon" class="size-4 shrink-0" />
          {{ source.name }}
        </div>
      </div>
      <div class="demo-cycle grid bg-white p-5 text-ink sm:col-span-2">
        <div v-for="source in sources" :key="source.name" class="col-start-1 row-start-1">
          <div class="flex items-center gap-2 text-xs text-mutedcopy">
            <UIcon name="i-lucide-file-text" />checkout / {{ source.name }}
          </div>
          <h4 class="my-2 text-xl font-medium tracking-tight">{{ source.title() }}</h4>
          <p class="text-sm leading-6">
            <template v-for="(part, index) in source.text().split(/(p95)/i)" :key="index">
              <mark v-if="index % 2" class="bg-blue-200 px-1 text-ink">{{ part }}</mark>
              <template v-else>{{ part }}</template>
            </template>
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
