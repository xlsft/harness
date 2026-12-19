<script setup lang="ts">
const { tt } = useLanguage()
const tasks = [
  { id: 'trace', label: () => tt('Trace the delay') },
  { id: 'test', label: () => tt('Test the fix') },
  { id: 'report', label: () => tt('Share report') }
] as const
const state = ref<{ completed: string[] }>({ completed: ['trace'] })
</script>

<template>
  <h3 class="demo-title">{{ tt('One workspace on every device.') }}</h3>
  <p class="leading-relaxed text-zinc-300">
    {{ tt('Start on your laptop and pick up on your phone. Connect to the same virtual machine from any device, with your files, tools and session right where you left them.') }}
  </p>
  <div class="bg-zinc-900">
    <div class="flex items-center justify-between gap-2 bg-zinc-800 px-3 py-3 text-sm">
      <span class="flex items-center gap-2"><UIcon name="i-lucide-cloud" class="size-5 text-blue-300" />checkout / WEB-42</span>
      <span class="flex items-center gap-2 text-xs text-green-300"><UIcon name="i-lucide-refresh-cw" />{{ tt('Synced') }}</span>
    </div>
    <div class="grid grid-cols-2 items-end gap-2 px-2 pt-4 sm:grid-cols-5 sm:gap-6 sm:px-6">
      <fieldset
        v-for="device in [
          { icon: 'i-lucide-laptop', label: tt('Laptop') },
          { icon: 'i-lucide-smartphone', label: tt('Phone') }
        ]"
        :key="device.icon"
        :aria-label="device.label"
        class="min-w-0 border-x-4 border-t-4 border-zinc-600 bg-white text-xs text-ink sm:text-sm sm:first:col-span-3 sm:last:col-span-2 sm:last:pt-3"
      >
        <div class="flex items-center justify-between bg-zinc-100 px-2 py-2 sm:px-3">
          <span class="flex items-center gap-1"><UIcon :name="device.icon" class="size-4" />{{ device.label }}</span>
          <span class="text-azure">{{ state.completed.length }}/{{ tasks.length }}</span>
        </div>
        <div class="flex h-1 gap-px bg-zinc-200">
          <span v-for="index in tasks.length" :key="index" class="flex-1 transition-colors" :class="{ 'bg-azure': index <= state.completed.length }" />
        </div>
        <label v-for="task in tasks" :key="task.id" class="flex cursor-pointer items-center gap-2 px-2 py-2 hover:bg-blue-50 sm:px-3">
          <input v-model="state.completed" type="checkbox" class="size-4 shrink-0 accent-azure" :value="task.id">
          <span :class="{ 'text-mutedcopy line-through': state.completed.includes(task.id) }">{{ task.label() }}</span>
        </label>
      </fieldset>
    </div>
  </div>
</template>
