<script setup lang="ts">
const { tt } = useLanguage()
const stages = [
  { icon: 'i-lucide-circle-dashed', label: () => tt('To do') },
  { icon: 'i-lucide-circle-dot', label: () => tt('In review') },
  { icon: 'i-lucide-circle-check', label: () => tt('Done') }
]
const state = ref<{ stage: number }>({ stage: 1 })
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Start a session from an issue.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Bring your team’s issues into one board. Move a task here and its status updates in your tracker.') }}</p>
  </div>
  <div class="mb-5 space-y-3 self-start">
    <div class="border border-zinc-700">
      <div class="flex flex-wrap items-center justify-between gap-2 bg-zinc-800 px-4 py-2 text-sm">
        <span class="flex items-center gap-2"><UIcon name="i-simple-icons-jira" class="text-blue-400" /> Jira / WEB-42</span>
        <span class="flex items-center gap-2 text-blue-300"><UIcon name="i-lucide-refresh-cw" />{{ stages[state.stage]!.label() }}</span>
      </div>
      <div class="grid grid-cols-3 divide-x divide-zinc-700">
        <button
          v-for="(stage, index) in stages"
          :key="stage.icon"
          type="button"
          :aria-label="stage.label()"
          :aria-pressed="index === state.stage"
          class="group flex min-w-0 flex-col gap-2 p-2 text-left text-sm hover:bg-zinc-800 active:bg-zinc-700 aria-pressed:bg-zinc-900 sm:p-3"
          @click="state.stage = index"
        >
          <span class="flex flex-wrap items-center gap-2">
            <UIcon :name="stage.icon" class="size-4" :class="['text-zinc-400', 'text-amber-300', 'text-green-300'][index]" />
            {{ stage.label() }}
          </span>
          <span v-if="index === state.stage" class="flex w-full flex-1 flex-col gap-2 bg-azure p-2 wrap-anywhere sm:p-3">
            <span class="font-medium">WEB-42</span>
            {{ tt('Slow checkout on mobile') }}
          </span>
          <span v-else class="flex min-h-19 w-full flex-1 items-center justify-center border border-dashed border-zinc-700 text-zinc-400 group-hover:border-blue-400 group-hover:text-blue-300">
            <UIcon name="i-lucide-plus" class="size-5" />
          </span>
        </button>
      </div>
      <p class="border-t border-zinc-700 px-4 py-2 text-sm text-zinc-400">{{ tt('Choose a column to move WEB-42.') }}</p>
    </div>
    <div class="flex flex-wrap gap-x-5 gap-y-3 text-sm">
      <span
        v-for="item in [
          { name: 'Jira', icon: 'i-simple-icons-jira' },
          { name: 'Linear', icon: 'i-simple-icons-linear' },
          { name: 'YouTrack', icon: 'i-simple-icons-jetbrains' },
          { name: 'GitHub', icon: 'i-simple-icons-github' },
          { name: 'GitLab', icon: 'i-simple-icons-gitlab' }
        ]"
        :key="item.name"
        class="flex items-center gap-2"
      >
        <UIcon :name="item.icon" class="size-4" />
        {{ item.name }}
      </span>
      <span class="text-zinc-400">{{ tt('And more...') }}</span>
    </div>
  </div>
</template>
