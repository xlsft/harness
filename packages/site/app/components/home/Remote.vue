<script setup lang="ts">
const { tt } = useLanguage()
const state = ref<{ sent?: boolean }>({})
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Control a session on your computer.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Your agent keeps working on your computer. Use your phone to check progress or send instructions while the computer stays online.') }}</p>
  </div>
  <div class="relative isolate flex min-h-70 flex-1 overflow-clip sm:min-h-56">
    <div class="absolute inset-y-0 left-0 w-4/5 bg-white text-ink">
      <div class="flex items-center gap-2 bg-zinc-800 px-4 py-3 text-sm text-zinc-300">
        <UIcon name="i-lucide-monitor" />{{ tt('Your computer') }}
        <span class="hidden text-zinc-400 lg:inline"> / checkout.html</span>
      </div>
      <div class="w-1/2 p-3 sm:w-3/4 sm:p-5">
        <h4 class="text-sm font-medium tracking-tight sm:text-lg">{{ tt('Checkout latency') }}</h4>
        <div class="mt-3 flex flex-wrap gap-3 sm:gap-6" aria-live="polite">
          <div v-for="metric in ['Median', 'p95']" :key="metric">
            <span class="block text-xs text-mutedcopy">{{ metric }}</span>
            <span class="text-lg font-medium tracking-tighter sm:text-2xl" :class="metric === 'Median' ? 'text-azure' : 'text-ink'">
              {{ metric === 'Median' ? '120 ms' : state.sent ? '420 ms' : '—' }}
            </span>
          </div>
        </div>
      </div>
      <svg viewBox="0 0 460 120" preserveAspectRatio="none" class="h-30 w-full" aria-hidden="true">
        <path d="M0 15H460M0 45H460M0 75H460M0 105H460" stroke="currentColor" class="text-line" />
        <path d="M0 40L32 48L48 35L73 47L90 40L125 53L144 48L160 62L174 57L198 68L215 58L245 66L275 64L293 71L325 65L354 68L460 68V120H0Z" class="fill-blue-100" />
        <path d="M0 40L32 48L48 35L73 47L90 40L125 53L144 48L160 62L174 57L198 68L215 58L245 66L275 64L293 71L325 65L354 68L460 68" class="fill-none stroke-azure stroke-3" />
        <path d="M0 8L20 18L40 10L76 24L85 16L112 26L135 21L168 34L190 28L210 39L234 32L267 42L274 34L298 39L330 33L460 39" class="fill-none stroke-ink stroke-3 motion-safe:transition-opacity" :class="state.sent ? 'opacity-100' : 'opacity-0'" />
      </svg>
    </div>
    <div class="relative mt-5 ml-auto w-3/5 border-x-4 border-t-4 border-zinc-600 bg-zinc-900 px-3 pt-2 sm:w-2/5 sm:px-4">
      <div class="flex items-center gap-1 text-xs text-zinc-300" aria-hidden="true">
        <span class="mr-auto">09:41</span>
        <UIcon name="i-lucide-signal" /><UIcon name="i-lucide-wifi" /><UIcon name="i-lucide-battery-full" class="size-4" />
      </div>
      <div class="mt-4 flex items-center gap-2 text-sm">
        <img src="/logo.svg" alt="Harness" class="w-5">WEB-42
      </div>
      <p class="my-3 text-sm leading-5">{{ state.sent ? tt('Added p95 to the report. It’s down to 420 ms.') : tt('Median is 120 ms. What else should I check?') }}</p>
      <button
        type="button"
        class="mb-4 flex w-full items-center justify-between gap-2 bg-azure p-3 text-left text-sm hover:bg-blue-700 active:bg-blue-800"
        @click="state.sent = state.sent ? undefined : true"
      >
        {{ state.sent ? tt('Replay demo') : tt('Add p95') }}
        <UIcon :name="state.sent ? 'i-lucide-rotate-ccw' : 'i-lucide-send'" class="size-4 shrink-0" />
      </button>
    </div>
  </div>
</template>
