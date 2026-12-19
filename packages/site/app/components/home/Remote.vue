<script setup lang="ts">
const { tt } = useLanguage()
const state = ref<{ sent?: boolean }>({})
</script>

<template>
  <h3 class="demo-title">{{ tt('One session, two devices.') }}</h3>
  <p class="leading-relaxed text-zinc-300">{{ tt('Check progress or give new instructions from another device while your agent stays on the original machine.') }}</p>
  <div class="grid gap-px border border-zinc-700 bg-zinc-700 sm:grid-cols-5">
    <div class="flex flex-col bg-ink sm:col-span-3">
      <div class="flex items-center gap-3 bg-zinc-800 px-4 py-3 text-sm">
        <UIcon name="i-lucide-monitor" class="size-5 text-blue-300" /> runner-01
      </div>
      <div class="flex flex-1 flex-col justify-center gap-4 p-5">
        <span class="text-sm text-zinc-400">checkout.html</span>
        <div v-for="metric in ['Median', 'p95']" :key="metric">
          <div class="mb-2 flex items-center justify-between text-sm">
            {{ metric }}
            <span v-if="metric === 'Median'">120 ms</span>
            <span v-else-if="state.sent">420 ms</span>
            <span v-else>—</span>
          </div>
          <div class="h-5 bg-zinc-800">
            <div v-if="metric === 'Median'" class="h-full w-1/5 bg-blue-400" />
            <div v-else class="h-full bg-blue-500 motion-safe:transition-all motion-safe:duration-500" :class="state.sent ? 'w-7/10' : 'w-0'" />
          </div>
        </div>
      </div>
    </div>
    <div class="flex flex-col bg-zinc-900 sm:col-span-2">
      <div class="flex items-center gap-3 bg-zinc-800 px-4 py-3 text-sm">
        <UIcon name="i-lucide-smartphone" class="size-5 text-blue-300" />{{ tt('You · phone') }}
      </div>
      <div class="flex flex-1 flex-col justify-between gap-4 p-4 text-sm leading-relaxed">
        <img src="/logo.svg" alt="" class="w-6">
        <p>{{ state.sent ? tt('Added p95 to the report. It’s down to 420 ms.') : tt('The median is down to 120 ms. Which other metric should I check?') }}</p>
        <button
          type="button"
          class="flex items-center justify-between gap-2 bg-azure p-3 text-left hover:bg-blue-700 active:bg-blue-800"
          @click="state.sent = state.sent ? undefined : true"
        >
          {{ state.sent ? tt('Replay demo') : tt('Include p95 in the same report.') }}
          <UIcon :name="state.sent ? 'i-lucide-rotate-ccw' : 'i-lucide-send'" class="size-4 shrink-0" />
        </button>
      </div>
    </div>
  </div>
</template>
