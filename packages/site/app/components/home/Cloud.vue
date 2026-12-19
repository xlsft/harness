<script setup lang="ts">
const { tt } = useLanguage()
const state = ref<{ device: 'desktop' | 'phone' }>({ device: 'desktop' })
</script>

<template>
  <h3 class="demo-title">{{ tt('Your VPS, from any device.') }}</h3>
  <p class="leading-relaxed text-zinc-300">
    {{ tt('Connect your VPS to Harness on your own server. Start on your computer and pick up the same session on your phone. The files and tools stay on the VPS.') }}
  </p>
  <div class="border border-zinc-700">
    <div class="grid grid-cols-2 divide-x divide-zinc-700">
      <button
        v-for="device in [
          { id: 'desktop', icon: 'i-lucide-monitor', label: tt('Computer') },
          { id: 'phone', icon: 'i-lucide-smartphone', label: tt('Phone') }
        ] as const"
        :key="device.id"
        type="button"
        :aria-pressed="state.device === device.id"
        class="flex items-center justify-center gap-2 py-4 text-sm hover:bg-zinc-800 active:bg-zinc-700 aria-pressed:bg-azure"
        @click="state.device = device.id"
      >
        <UIcon :name="device.icon" class="size-5" />{{ device.label }}
      </button>
    </div>
    <div aria-hidden="true" class="relative mx-auto h-10 w-1/2 border-b border-zinc-600">
      <span class="absolute top-0 h-full w-0.5 bg-blue-400 motion-safe:transition-all" :class="state.device === 'desktop' ? 'left-0' : 'left-full'" />
      <span class="absolute bottom-0 h-0.5 w-1/2 bg-blue-400 motion-safe:transition-all" :class="state.device === 'desktop' ? 'left-0' : 'left-1/2'" />
    </div>
    <div class="mx-auto flex w-fit items-center gap-2 border-x border-b border-zinc-600 bg-zinc-900 px-4 py-2">
      <img src="/logo.svg" alt="" class="w-6">Harness
    </div>
    <div class="mx-auto h-6 w-0.5 bg-blue-400" />
    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-700 bg-zinc-900 p-5">
      <div class="flex items-center gap-3">
        <UIcon name="i-lucide-server" class="size-6 text-blue-300" />
        <span>vps-01 / checkout</span>
      </div>
      <span class="flex items-center gap-2 text-sm text-green-300"><UIcon name="i-lucide-activity" /> WEB-42 · {{ tt('Running') }}</span>
    </div>
  </div>
</template>
