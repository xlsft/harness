<script setup lang="ts">
defineProps<{ active: boolean }>()
const { tt } = useLanguage()
const devices = [
  { icon: 'i-lucide-laptop', label: () => tt('Laptop') },
  { icon: 'i-lucide-smartphone', label: () => tt('Phone') },
  { icon: 'i-lucide-monitor', label: () => tt('Desktop') },
  { icon: 'i-lucide-tablet', label: () => tt('Tablet') },
  { icon: 'i-lucide-globe', label: () => tt('Browser') }
]
const sessions = ['checkout', 'api', 'mobile']
const inbound = [
  'M0 24 H42 L122 104 H210',
  'M0 72 H58 L98 112 H210',
  'M0 120 H210',
  'M0 168 H58 L98 128 H210',
  'M0 216 H42 L122 136 H210'
]
const outbound = [
  'M210 110 H288 L358 40 H420',
  'M210 120 H420',
  'M210 130 H288 L358 200 H420'
]
const state = ref({ device: 0, session: 0 })

function advance() {
  state.value.device = (state.value.device + 1) % devices.length
  state.value.session = (state.value.session + 1) % sessions.length
}
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Your own virtual machine.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Your files and tools live on your server. Open the same workspace from your laptop, phone or any other device.') }}</p>
  </div>
  <div class="cloud-map relative mb-5 grid h-60 grid-cols-12 self-start">
    <div class="col-span-2 grid grid-rows-5 sm:col-span-3">
      <div
        v-for="(device, index) in devices"
        :key="device.icon"
        class="flex items-center gap-2 text-xs transition-colors duration-300 sm:gap-3 sm:text-sm"
        :class="state.device === index ? 'text-blue-300' : 'text-zinc-500'"
      >
        <UIcon :name="device.icon" class="size-6 shrink-0" />
        <span class="sr-only sm:not-sr-only">{{ device.label() }}</span>
        <span class="ml-auto size-1.5 shrink-0 bg-current" />
      </div>
    </div>
    <div class="relative col-span-6 sm:col-span-5">
      <svg viewBox="0 0 420 240" preserveAspectRatio="none" aria-hidden="true" class="absolute inset-0 size-full fill-none stroke-zinc-700">
        <path v-for="line in [...inbound, ...outbound]" :key="line" :d="line" vector-effect="non-scaling-stroke" />
        <g v-if="active" :key="state.device">
          <g v-for="(line, index) in [inbound[state.device], outbound[state.session]]" :key="line" :class="{ 'cloud-outbound': index }">
            <path :d="line" pathLength="100" class="cloud-trace stroke-azure" stroke-width="2" vector-effect="non-scaling-stroke" />
            <path :d="line" pathLength="100" class="cloud-pulse stroke-blue-200" stroke-width="4" vector-effect="non-scaling-stroke" />
          </g>
        </g>
      </svg>
      <div :key="state.device" class="cloud-hub absolute top-1/2 left-1/2 flex size-14 -translate-1/2 items-center justify-center bg-azure sm:size-18" @animationend.self="advance">
        <img src="/logo.svg" :alt="tt('Your Harness server')" class="w-3/5 brightness-0 invert">
      </div>
      <span class="absolute top-3/4 left-1/2 -translate-x-1/2 bg-ink px-1 text-center text-xs text-zinc-300">{{ tt('Your Harness server') }}</span>
    </div>
    <div class="col-span-4 grid grid-rows-3">
      <div
        v-for="(session, index) in sessions"
        :key="session"
        class="flex items-center gap-2 sm:gap-3"
        :class="state.session === index ? 'text-blue-300' : 'text-zinc-500'"
      >
        <span class="size-1.5 shrink-0 bg-current" />
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <span class="flex items-center gap-1 text-xs sm:gap-2 sm:text-sm">
            <UIcon name="i-lucide-cloud" class="size-4 shrink-0 sm:size-5" />{{ session }}
          </span>
          <span aria-hidden="true" class="flex h-5 items-center gap-px" :class="{ 'cloud-meter': state.session === index }">
            <span v-for="bar in 24" :key="bar" class="h-full min-w-0 flex-1 scale-y-15 bg-current" />
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
