<script setup lang="ts">
const { tt } = useLanguage()
const devices = [
  { icon: 'i-lucide-laptop', label: () => tt('Laptop') },
  { icon: 'i-lucide-smartphone', label: () => tt('Phone') },
  { icon: 'i-lucide-monitor', label: () => tt('Desktop') },
  { icon: 'i-lucide-tablet', label: () => tt('Tablet') },
  { icon: 'i-lucide-globe', label: () => tt('Browser') }
]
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
const routes = [
  { devices: [0, 1], session: 'checkout' },
  { devices: [1, 2, 3], session: 'api' },
  { devices: [3, 4], session: 'mobile' }
]
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Your own virtual machine.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Your files and tools live on your server. Open the same workspace from your laptop, phone or any other device.') }}</p>
  </div>
  <div class="cloud-map mb-5 self-start border border-zinc-700">
    <div class="flex items-center justify-between bg-zinc-800 px-4 py-2 text-sm">
      <span class="flex items-center gap-2">
        <UIcon name="i-lucide-server" class="size-4 text-blue-300" />{{ tt('Your Harness server') }}
      </span>
      <span class="text-xs text-zinc-400">WEB-42</span>
    </div>
    <div class="grid h-50 grid-cols-12">
      <div class="col-span-2 grid grid-rows-5 sm:col-span-3">
        <div
          v-for="(device, index) in devices"
          :key="device.icon"
          class="relative flex items-center gap-2 pl-2 text-xs text-zinc-400 sm:pl-4 sm:text-sm"
        >
          <UIcon :name="device.icon" class="size-5 shrink-0" />
          <span class="sr-only sm:not-sr-only">{{ device.label() }}</span>
          <template v-for="route in routes" :key="route.session">
            <span
              v-if="route.devices.includes(index)"
              :data-route="route.session"
              class="cloud-link absolute inset-0 flex items-center gap-2 bg-blue-950 pl-2 text-blue-200 sm:pl-4"
              aria-hidden="true"
            >
              <UIcon :name="device.icon" class="size-5 shrink-0" />
              <span class="hidden sm:inline">{{ device.label() }}</span>
              <span class="ml-auto h-full w-0.5 bg-blue-400" />
            </span>
          </template>
        </div>
      </div>
      <div class="relative col-span-6 sm:col-span-5">
        <svg viewBox="0 0 420 240" preserveAspectRatio="none" aria-hidden="true" class="absolute inset-0 size-full fill-none stroke-zinc-700">
          <path v-for="line in [...inbound, ...outbound]" :key="line" :d="line" vector-effect="non-scaling-stroke" />
          <g v-for="(route, index) in routes" :key="route.session" :data-route="route.session" class="cloud-link">
            <path v-for="id in route.devices" :key="id" :d="inbound[id]" class="stroke-blue-400" stroke-width="2" vector-effect="non-scaling-stroke" />
            <path v-for="id in route.devices" :key="inbound[id]" :d="inbound[id]" pathLength="100" class="cloud-pulse stroke-white" stroke-width="3" vector-effect="non-scaling-stroke" />
            <path :d="outbound[index]" class="stroke-blue-400" stroke-width="2" vector-effect="non-scaling-stroke" />
            <path :d="outbound[index]" pathLength="100" class="cloud-pulse cloud-outbound stroke-white" stroke-width="3" vector-effect="non-scaling-stroke" />
          </g>
        </svg>
        <div class="absolute top-1/2 left-1/2 flex size-12 -translate-1/2 items-center justify-center bg-azure sm:size-15">
          <img src="/logo.svg" alt="" class="w-3/5 brightness-0 invert">
        </div>
      </div>
      <div class="col-span-4 grid grid-rows-3 divide-y divide-zinc-700 border-l border-zinc-700 bg-zinc-900">
        <div v-for="route in routes" :key="route.session" class="relative flex items-center gap-2 px-2 text-xs sm:px-4 sm:text-sm">
          <span :data-route="route.session" class="cloud-link absolute inset-0 bg-azure" />
          <UIcon name="i-lucide-cloud" class="relative size-4 shrink-0 sm:size-5" />
          <span class="relative">{{ route.session }}</span>
          <span class="cloud-link relative ml-auto hidden sm:flex" :data-route="route.session">
            <UIcon name="i-lucide-users" class="size-4" />
            <span class="ml-1 text-xs">{{ route.devices.length }}</span>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
