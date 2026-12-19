<script setup lang="ts">
const { tt } = useLanguage()
const panels = [
  { id: 'artifact', icon: 'i-lucide-file-chart-column', label: () => tt('Artifacts') },
  { id: 'session', icon: 'i-lucide-cloud', label: () => tt('Cloud sessions') },
  { id: 'remote', icon: 'i-lucide-monitor-smartphone', label: () => tt('Remote control') },
  { id: 'issues', icon: 'i-lucide-list-checks', label: () => tt('Issue tracker') },
  { id: 'knowledge', icon: 'i-lucide-book-open', label: () => tt('Knowledge base') }
] as const
const state = ref<{ panel: typeof panels[number]['id'] }>({ panel: 'artifact' })
</script>

<template>
  <section id="workspace" class="bg-ink text-white">
    <div class="gutter flex flex-wrap items-center justify-between gap-3 border-b border-zinc-700 py-3">
      <h2 class="flex items-center gap-3 text-lg tracking-tight">
        <UIcon name="i-lucide-folder-git-2" class="size-5 text-blue-400" />
        {{ tt('Project demo') }} / checkout
      </h2>
      <span class="text-sm text-zinc-400">WEB-42</span>
    </div>
    <div class="grid lg:grid-cols-3">
      <div class="grid grid-cols-2 border-zinc-700 lg:grid-cols-1 lg:grid-rows-5 lg:border-r">
        <button
          v-for="panel in panels"
          :key="panel.id"
          type="button"
          :aria-pressed="state.panel === panel.id"
          :aria-controls="`example-${panel.id}`"
          class="flex min-w-0 items-center gap-2 wrap-anywhere border-zinc-700 px-3 py-3 text-left text-sm text-zinc-300 hover:bg-zinc-800 active:bg-zinc-700 aria-pressed:bg-azure aria-pressed:text-white max-lg:border-b max-lg:odd:border-r max-lg:last:col-span-2 max-lg:last:border-r-0 sm:text-base lg:gutter lg:py-4 lg:not-last:border-b xl:text-lg"
          @click="state.panel = panel.id"
        >
          <UIcon :name="panel.icon" class="size-5 shrink-0" />
          {{ panel.label() }}
        </button>
      </div>
      <div aria-live="polite" class="gutter grid min-w-0 items-center pt-5 lg:col-span-2">
        <div
          v-for="panel in panels"
          :id="`example-${panel.id}`"
          :key="panel.id"
          :class="panel.id === 'artifact' || panel.id === 'remote' ? 'self-stretch' : 'mb-5'"
          :inert="state.panel !== panel.id"
          class="col-start-1 row-start-1 flex min-w-0 flex-col gap-3 inert:invisible"
        >
          <template v-if="panel.id === 'artifact'">
            <p class="text-sm leading-6 text-zinc-300">
              {{ tt('Keep an artifact private, share it with your team or publish it for anyone with the link.') }}
              {{ tt('Each artifact can save state in its own database, so everyone on a shared checklist sees the same progress.') }}
            </p>
            <HomeArtifact />
          </template>
          <HomeCloud v-else-if="panel.id === 'session'" />
          <HomeRemote v-else-if="panel.id === 'remote'" />
          <HomeIssues v-else-if="panel.id === 'issues'" />
          <HomeKnowledge v-else />
        </div>
      </div>
    </div>
  </section>
</template>
