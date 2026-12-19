<script setup lang="ts">
const { tt } = useLanguage()
const state = ref<{ launched?: boolean }>({})
const tools = [
  { name: 'Git', icon: 'i-simple-icons-git' },
  { name: 'Node.js', icon: 'i-simple-icons-nodedotjs' },
  { name: 'pnpm', icon: 'i-simple-icons-pnpm' }
]
</script>

<template>
  <h3 class="demo-title">{{ tt('One image, many workspaces.') }}</h3>
  <p class="leading-relaxed text-zinc-300">
    {{ tt('Harness launches virtual machines on your own server. Build an image once and every VPS starts with your agent’s tools already installed.') }}
  </p>
  <div class="divide-y divide-zinc-700 border border-zinc-700 text-sm">
    <div class="flex flex-wrap items-center justify-between gap-2 bg-zinc-800 px-4 py-3">
      <span class="flex items-center gap-2">
        <UIcon name="i-lucide-server" class="size-5 text-blue-300" />
        {{ tt('Your server') }} / host-01
      </span>
      <span class="flex items-center gap-2 text-xs text-zinc-300">
        <span class="flex gap-1" aria-hidden="true">
          <span v-for="core in 8" :key="core" class="h-4 w-1.5 transition-colors" :class="core <= (state.launched ? 4 : 2) ? 'bg-blue-400' : 'bg-zinc-600'" />
        </span>
        {{ state.launched ? 4 : 2 }}/8 vCPU
      </span>
    </div>
    <div class="grid gap-px bg-zinc-700 sm:grid-cols-2">
      <div class="flex flex-col justify-center gap-3 bg-zinc-900 p-4">
        <span class="flex items-center gap-2 text-xs text-zinc-400">
          <UIcon name="i-lucide-layers" class="size-4" />{{ tt('Base image') }}
        </span>
        <span class="flex items-center gap-2 text-lg">
          <UIcon name="i-simple-icons-ubuntu" class="size-5 text-blue-300" />checkout:latest
        </span>
        <ul class="flex flex-wrap gap-3 text-xs text-zinc-300">
          <li v-for="tool in tools" :key="tool.name" class="flex items-center gap-1.5">
            <UIcon :name="tool.icon" class="size-4" />{{ tool.name }}
          </li>
        </ul>
      </div>
      <div class="grid grid-rows-3 divide-y divide-zinc-700 bg-ink">
        <div v-for="index in 2" :key="index" class="flex items-center justify-between gap-2 px-3 py-3">
          <span class="flex items-center gap-2">
            <UIcon name="i-lucide-box" class="size-4 text-blue-300" />{{ index === 1 || state.launched ? `vps-0${index}` : tt('New VPS') }}
          </span>
          <span v-if="index === 1 || state.launched" class="flex items-center gap-2 text-xs text-green-300">
            <UIcon name="i-lucide-activity" />{{ tt('Running') }}
          </span>
          <span v-else class="text-xs text-zinc-400">{{ tt('Available') }}</span>
        </div>
        <button type="button" class="flex items-center justify-center gap-2 bg-azure px-2 py-2 hover:bg-blue-700" @click="state.launched = state.launched ? undefined : true">
          <UIcon :name="state.launched ? 'i-lucide-rotate-ccw' : 'i-lucide-plus'" />
          {{ state.launched ? tt('Replay demo') : tt('Launch from image') }}
        </button>
      </div>
    </div>
  </div>
</template>
