<script setup lang="ts">
const props = defineProps<{ active: boolean }>()
const { tt } = useLanguage()
const CLOUD_ROUTE_MS = 3200
const devices = [
  { icon: 'i-lucide-laptop', label: () => tt('Laptop') },
  { icon: 'i-lucide-smartphone', label: () => tt('Phone') },
  { icon: 'i-lucide-monitor', label: () => tt('Desktop') },
  { icon: 'i-lucide-tablet', label: () => tt('Tablet') },
  { icon: 'i-lucide-globe', label: () => tt('Browser') }
]
const sessions = ['checkout', 'api', 'mobile']
const inbound = devices.map((_, index) => {
  const x = 60 + index * 120
  return `M${x} 0 C${x} 30 300 14 300 44`
})
const outbound = sessions.map((_, index) => {
  const x = 100 + index * 200
  return `M300 0 C300 30 ${x} 14 ${x} 44`
})
const state = ref<{ device: number, session: number, playing?: boolean }>({ device: 0, session: 0 })

function select(device: number, session: number) {
  state.value = { device, session }
}

onMounted(() => {
  state.value.playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
})

watchEffect((cleanup) => {
  if (!props.active || !state.value.playing) return
  const timer = window.setInterval(() => {
    state.value.device = (state.value.device + 1) % devices.length
    state.value.session = (state.value.session + 1) % sessions.length
  }, CLOUD_ROUTE_MS)
  cleanup(() => window.clearInterval(timer))
})
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Your own virtual machine.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Your files and tools live on your server. Open the same workspace from your laptop, phone or any other device.') }}</p>
  </div>
  <div class="mb-5 self-start">
    <div class="grid grid-cols-5">
      <button
        v-for="(device, index) in devices"
        :key="device.icon"
        type="button"
        :aria-label="device.label()"
        :aria-pressed="state.device === index"
        class="flex flex-col items-center gap-1 py-2 text-xs text-zinc-400 transition-colors hover:text-white aria-pressed:text-blue-400"
        @click="select(index, state.session)"
      >
        <UIcon :name="device.icon" class="size-6" />
        <span class="hidden sm:inline">{{ device.label() }}</span>
      </button>
    </div>
    <svg viewBox="0 0 600 44" preserveAspectRatio="none" aria-hidden="true" class="h-11 w-full fill-none stroke-zinc-700">
      <path v-for="(_, i) in devices" :key="i" :d="inbound[i]" />
      <path :d="inbound[state.device]" class="stroke-blue-400 stroke-2" />
      <path v-if="state.playing" :key="state.device" :d="inbound[state.device]" pathLength="100" class="cloud-pulse stroke-white stroke-3" />
    </svg>
    <div class="relative flex justify-center">
      <div class="flex items-center gap-3 bg-azure px-5 py-3 text-sm font-medium">
        <img src="/logo.svg" alt="" class="w-6 brightness-0 invert">{{ tt('Your Harness server') }}
      </div>
      <button
        type="button"
        class="absolute right-0 flex size-11 items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-white"
        :aria-label="state.playing ? tt('Pause animation') : tt('Play animation')"
        @click="state.playing = !state.playing"
      >
        <UIcon :name="state.playing ? 'i-lucide-pause' : 'i-lucide-play'" class="size-5" />
      </button>
    </div>
    <svg viewBox="0 0 600 44" preserveAspectRatio="none" aria-hidden="true" class="h-11 w-full fill-none stroke-zinc-700">
      <path v-for="(_, i) in sessions" :key="i" :d="outbound[i]" />
      <path :d="outbound[state.session]" class="stroke-blue-400 stroke-2" />
      <path v-if="state.playing" :key="state.session" :d="outbound[state.session]" pathLength="100" class="cloud-pulse cloud-outbound stroke-white stroke-3" />
    </svg>
    <div class="grid grid-cols-3 divide-x divide-zinc-700">
      <button
        v-for="(session, index) in sessions"
        :key="session"
        type="button"
        :aria-pressed="state.session === index"
        class="flex flex-col items-center justify-center gap-2 bg-zinc-900 py-3 text-xs text-zinc-300 transition-colors hover:bg-zinc-800 aria-pressed:bg-blue-950 aria-pressed:text-blue-300 sm:flex-row sm:text-sm"
        @click="select(state.device, index)"
      >
        <UIcon name="i-lucide-cloud" class="size-5" />{{ session }}
      </button>
    </div>
  </div>
</template>
