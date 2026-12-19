<script setup lang="ts">
const { tt } = useLanguage()
const state = ref<{ p95?: boolean }>({})
const selection = computed<string>(() => state.value.p95
  ? tt('p95 fell from 840 to 420 ms')
  : tt('median latency fell from 320 to 120 ms'))
</script>

<template>
  <article class="flex min-w-0 flex-1 flex-col bg-white text-ink">
    <div class="flex items-center gap-3 border-b border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 sm:gap-5 sm:px-5" aria-hidden="true">
      <div class="flex gap-1.5">
        <span v-for="index in 3" :key="index" class="size-2.5 bg-zinc-500" />
      </div>
      <div class="hidden items-center gap-3 sm:flex">
        <UIcon name="i-lucide-chevron-left" />
        <UIcon name="i-lucide-chevron-right" />
      </div>
      <div class="flex min-w-0 flex-1 items-center justify-center gap-2 bg-ink px-2 py-1.5">
        <UIcon name="i-lucide-globe" class="shrink-0 text-zinc-400" />
        <span class="truncate">artifacts / checkout.html</span>
      </div>
      <UIcon name="i-lucide-ellipsis" class="size-5 shrink-0" />
    </div>
    <div class="min-h-72 flex-1 basis-0 overflow-y-auto px-4 py-3 text-sm sm:min-h-54 sm:px-6">
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span class="text-mutedcopy">{{ tt('Performance report') }} · v2</span>
        <button type="button" class="nav flex items-center gap-2" @click="state.p95 = state.p95 ? undefined : true">
          <UIcon name="i-lucide-refresh-cw" />
          {{ state.p95 ? tt('Show median') : tt('Show p95') }}
        </button>
      </div>
      <h4 class="text-2xl font-medium tracking-tight">{{ tt('Checkout latency') }}</h4>
      <p class="mt-4 leading-6">
        {{ tt('After removing the duplicate request,') }}
        <span :key="selection" class="artifact-quote relative mt-10 inline-block max-w-full align-baseline">
          <span class="absolute bottom-full left-0 flex items-center gap-2 bg-azure px-3 py-1.5 font-medium whitespace-nowrap text-white">
            <img src="/logo.svg" alt="" class="w-5 brightness-0 invert">
            {{ tt('Ask Agent') }}
          </span>
          <mark class="bg-blue-200 py-0.5 text-ink">{{ selection }}</mark>.
        </span>
      </p>
      <p class="mt-4 leading-6">{{ tt('We traced the delay to a second inventory check at checkout.') }}</p>
      <p class="mt-4 leading-6 text-mutedcopy">{{ tt('The next release should include a regression test for slow mobile connections.') }}</p>
    </div>
  </article>
</template>
