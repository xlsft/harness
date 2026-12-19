<script setup lang="ts">
const { tt } = useLanguage()
const panels = [
  { id: 'artifact', icon: 'i-lucide-file-chart-column', label: () => tt('Artifacts') },
  { id: 'session', icon: 'i-lucide-cloud', label: () => tt('Cloud sessions') },
  { id: 'remote', icon: 'i-lucide-monitor-smartphone', label: () => tt('Remote control') },
  { id: 'issues', icon: 'i-lucide-list-checks', label: () => tt('Issue tracker') },
  { id: 'knowledge', icon: 'i-lucide-book-open', label: () => tt('Knowledge base') }
] as const
const latency = { median: [320, 120], p95: [840, 420] } as const
const state = ref<{ panel: typeof panels[number]['id'], p95?: boolean }>({ panel: 'artifact' })
</script>

<template>
  <section id="workspace" class="bg-ink text-white">
    <div class="gutter flex flex-wrap items-center justify-between gap-3 border-b border-zinc-700 py-6">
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
          aria-controls="example"
          class="flex min-w-0 items-center gap-2 wrap-anywhere border-zinc-700 px-3 py-4 text-left text-sm text-zinc-300 hover:bg-zinc-800 active:bg-zinc-700 aria-pressed:bg-azure aria-pressed:text-white max-lg:border-b max-lg:odd:border-r max-lg:last:col-span-2 max-lg:last:border-r-0 sm:text-base lg:gutter lg:py-6 lg:not-last:border-b xl:text-lg"
          @click="state.panel = panel.id"
        >
          <UIcon :name="panel.icon" class="size-5 shrink-0" />
          {{ panel.label() }}
        </button>
      </div>
      <div id="example" aria-live="polite" class="gutter flex min-h-100 min-w-0 flex-col justify-center gap-6 py-10 lg:col-span-2">
        <template v-if="state.panel === 'artifact'">
          <p class="text-zinc-300">{{ tt('Open a report or prototype your agent published, without digging through chat.') }}</p>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h3 class="demo-title">{{ tt('Checkout latency') }}</h3>
            <button type="button" class="flex items-center gap-2 py-2 text-sm text-blue-300 hover:text-white active:text-blue-400" :aria-pressed="!!state.p95" @click="state.p95 = state.p95 ? undefined : true">
              <UIcon name="i-lucide-refresh-cw" class="size-4" />
              {{ state.p95 ? tt('Show median') : tt('Show p95') }}
            </button>
          </div>
          <div class="space-y-5">
            <div v-for="(label, index) in [tt('Before'), tt('After')]" :key="index">
              <div class="mb-2 flex justify-between gap-2 text-sm">
                <span>{{ label }}</span>
                <span>{{ latency[state.p95 ? 'p95' : 'median'][index] }} ms</span>
              </div>
              <div class="h-7 bg-zinc-800" aria-hidden="true">
                <div
                  class="h-full motion-safe:transition-all"
                  :class="index === 0 ? 'bg-zinc-500' : 'bg-blue-500'"
                  :style="{ width: latency[state.p95 ? 'p95' : 'median'][index]! / 10 + '%' }"
                />
              </div>
            </div>
          </div>
        </template>
        <template v-else-if="state.panel === 'session'">
          <h3 class="demo-title">{{ tt('A workspace for every task.') }}</h3>
          <p class="text-zinc-300">{{ tt('Run tasks in parallel on your own servers. Each session gets a separate container and its own Git branch.') }}</p>
          <ul class="divide-y divide-zinc-700">
            <li
              v-for="session in [
                { branch: 'checkout-api', task: tt('Profile the checkout API') },
                { branch: 'query-plans', task: tt('Compare query plans') },
                { branch: 'mobile-tests', task: tt('Run mobile checkout tests') }
              ]"
              :key="session.branch"
              class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3"
            >
              <span class="flex items-center gap-3">
                <UIcon name="i-lucide-cloud" class="shrink-0 text-blue-300" />
                {{ session.task }}
              </span>
              <span class="flex items-center gap-2 text-sm text-zinc-400">
                <UIcon name="i-lucide-git-branch" />
                harness/{{ session.branch }}
              </span>
            </li>
          </ul>
        </template>
        <template v-else-if="state.panel === 'remote'">
          <h3 class="demo-title">{{ tt('One session, two devices.') }}</h3>
          <p class="text-zinc-300">{{ tt('Check progress or give new instructions from another device while your agent stays on the original machine.') }}</p>
          <div class="flex items-center gap-3 text-blue-300"><UIcon name="i-lucide-monitor" /> runner-01</div>
          <p>{{ tt('The median is down to 120 ms. Which other metric should I check?') }}</p>
          <div class="flex items-center gap-3 text-blue-300"><UIcon name="i-lucide-smartphone" /> {{ tt('You · phone') }}</div>
          <p>{{ tt('Include p95 in the same report.') }}</p>
        </template>
        <template v-else-if="state.panel === 'issues'">
          <h3 class="demo-title">{{ tt('Slow checkout on mobile') }}</h3>
          <div class="flex flex-wrap items-center gap-3 text-blue-300"><UIcon name="i-simple-icons-jira" /> Jira / WEB-42 <UIcon name="i-lucide-refresh-cw" /> {{ tt('In review') }}</div>
          <p class="text-zinc-300">{{ tt('Pull issues into a project board, start a session from a task and send updates back to the tracker.') }}</p>
          <p class="text-sm leading-7">Jira · Linear · YouTrack · GitHub · GitLab</p>
        </template>
        <template v-else>
          <h3 class="demo-title">{{ tt('Search the docs your team already uses.') }}</h3>
          <p class="text-zinc-300">{{ tt('Agents can search shared notes and read current pages directly from Confluence, Linear and YouTrack.') }}</p>
          <div class="flex items-center gap-3 text-blue-300"><UIcon name="i-simple-icons-confluence" /> Confluence / {{ tt('Performance targets') }}</div>
          <blockquote>{{ tt('For mobile checkout, keep p95 under 500 ms. Include both median and p95 in release reports.') }}</blockquote>
        </template>
      </div>
    </div>
  </section>
</template>
