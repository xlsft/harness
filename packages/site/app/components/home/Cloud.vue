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
const inbound = devices.map((_, index) => {
  const x = 60 + index * 120
  return `M${x} 0 C${x} 30 300 14 300 44`
})
const outbound = sessions.map((_, index) => {
  const x = 100 + index * 200
  return `M300 0 C300 30 ${x} 14 ${x} 44`
})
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
  <div class="mb-5 self-start">
    <div class="grid grid-cols-5">
      <div
        v-for="(device, index) in devices"
        :key="device.icon"
        :class="state.device === index ? 'text-blue-400' : 'text-zinc-400'"
        class="flex flex-col items-center gap-1 py-2 text-xs transition-colors duration-300"
      >
        <UIcon :name="device.icon" class="size-6" />
        <span class="sr-only sm:not-sr-only">{{ device.label() }}</span>
      </div>
    </div>
    <svg viewBox="0 0 600 44" preserveAspectRatio="none" aria-hidden="true" class="h-11 w-full fill-none stroke-zinc-700">
      <path v-for="(_, i) in devices" :key="i" :d="inbound[i]" />
      <path :d="inbound[state.device]" class="stroke-blue-400 stroke-2" />
      <path v-if="active" :key="state.device" :d="inbound[state.device]" pathLength="100" class="cloud-pulse stroke-white stroke-3" />
    </svg>
    <div class="mx-auto flex w-fit items-center gap-3 bg-azure px-5 py-3 text-sm font-medium">
      <img src="/logo.svg" alt="" class="w-6 brightness-0 invert">{{ tt('Your Harness server') }}
    </div>
    <svg viewBox="0 0 600 44" preserveAspectRatio="none" aria-hidden="true" class="h-11 w-full fill-none stroke-zinc-700">
      <path v-for="(_, i) in sessions" :key="i" :d="outbound[i]" />
      <path :d="outbound[state.session]" class="stroke-blue-400 stroke-2" />
      <path v-if="active" :key="state.session" :d="outbound[state.session]" pathLength="100" class="cloud-pulse cloud-outbound stroke-white stroke-3" @animationend="advance" />
    </svg>
    <div class="grid grid-cols-3">
      <div
        v-for="(session, index) in sessions"
        :key="session"
        :class="state.session === index ? 'text-blue-300' : 'text-zinc-400'"
        class="flex flex-col items-center justify-center gap-2 py-3 text-xs transition-colors duration-300 sm:flex-row sm:text-sm"
      >
        <UIcon name="i-lucide-cloud" class="size-5" />{{ session }}
      </div>
    </div>
  </div>
</template>
