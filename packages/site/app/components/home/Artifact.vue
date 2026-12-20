<script setup lang="ts">
const { tt } = useLanguage()
</script>

<template>
  <article class="flex min-w-0 flex-1 flex-col border-x border-t border-zinc-700 bg-white text-ink">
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
    <div class="min-h-72 flex-1 basis-0 overflow-clip px-4 py-4 text-sm sm:min-h-54 sm:px-6">
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span class="text-mutedcopy">{{ tt('Performance report') }} · v2</span>
      </div>
      <h4 class="mt-1 text-2xl font-medium tracking-tight">{{ tt('Checkout latency') }}</h4>
      <p class="mt-2 leading-5">{{ tt('We traced the delay to a second inventory check at checkout.') }}</p>
      <p class="leading-5">
        {{ tt('After removing the duplicate request,') }}
        <span class="artifact-quote relative inline-block max-w-full align-baseline">
          <span class="absolute bottom-full left-0 flex items-center gap-2 bg-azure px-2 py-1 font-medium whitespace-nowrap text-white">
            <img src="/logo.svg" alt="" class="w-5 brightness-0 invert">
            {{ tt('Ask Agent') }}
          </span>
          <mark class="bg-blue-200 py-0.5 text-ink">{{ tt('median latency fell from 320 to 120 ms.') }}</mark>
        </span>
      </p>
      <table class="mt-3 w-full text-right text-xs">
        <thead class="bg-zinc-100 text-mutedcopy">
          <tr>
            <th class="px-2 py-1 text-left">{{ tt('Metric') }}</th>
            <th class="px-2">{{ tt('Before') }}</th>
            <th class="px-2">{{ tt('After') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in [[tt('Median'), 320, 120], ['p95', 840, 420]]" :key="row[0]" class="border-b border-line">
            <th class="px-2 py-1 text-left font-normal">{{ row[0] }}</th>
            <td class="px-2">{{ row[1] }} {{ tt('ms') }}</td>
            <td class="px-2 text-green-700">{{ row[2] }} {{ tt('ms') }}</td>
          </tr>
        </tbody>
      </table>
      <p class="mt-2 leading-5 text-mutedcopy">{{ tt('The next release should include a regression test for slow mobile connections.') }}</p>
    </div>
  </article>
</template>
