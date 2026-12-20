<script setup lang="ts">
const { tt } = useLanguage()
const stages = [
  { icon: 'i-lucide-circle-dashed', label: () => tt('To do') },
  { icon: 'i-lucide-circle-dot', label: () => tt('In review') },
  { icon: 'i-lucide-circle-check', label: () => tt('Done') }
]
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Start a session from an issue.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Bring your team’s issues into one board. Move a task here and its status updates in your tracker.') }}</p>
  </div>
  <div class="mb-5 space-y-3 self-start">
    <div class="demo-board border border-zinc-700">
      <div class="flex flex-wrap items-center justify-between gap-2 bg-zinc-800 px-4 py-2 text-sm">
        <span class="flex items-center gap-2"><UIcon name="i-simple-icons-jira" class="text-blue-400" /> Jira / WEB-42</span>
        <span class="flex items-center gap-2 text-blue-300">
          <UIcon name="i-lucide-refresh-cw" />
          <span class="h-5 overflow-clip">
            <span class="demo-status grid text-right">
              <span v-for="stage in stages" :key="stage.icon" class="h-5 leading-5">{{ stage.label() }}</span>
            </span>
          </span>
        </span>
      </div>
      <div class="relative grid grid-cols-3 text-sm">
        <div class="absolute inset-0 grid grid-cols-3 divide-x divide-zinc-700" aria-hidden="true">
          <div v-for="stage in stages" :key="stage.icon" />
        </div>
        <div v-for="(stage, index) in stages" :key="stage.icon" class="flex flex-wrap items-center gap-2 p-2 sm:p-3">
          <UIcon :name="stage.icon" class="size-4" :class="['text-zinc-400', 'text-amber-300', 'text-green-300'][index]" />
          {{ stage.label() }}
        </div>
        <div class="demo-ticket relative min-w-0 px-2 pb-3 sm:px-3">
          <div class="flex flex-col gap-2 bg-azure p-2 wrap-anywhere sm:p-3">
            <span class="flex flex-wrap items-center justify-between gap-1 font-medium">
              WEB-42
              <span class="size-4 overflow-clip" aria-hidden="true">
                <span class="demo-status grid">
                  <UIcon v-for="stage in stages" :key="stage.icon" :name="stage.icon" class="size-4" />
                </span>
              </span>
            </span>
            {{ tt('Slow checkout on mobile') }}
          </div>
        </div>
      </div>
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
