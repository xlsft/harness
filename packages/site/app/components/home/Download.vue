<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { useClientStore } from '~/stores/client.store'

const { tt } = useLanguage()
const client = useClientStore()
const controller = new AbortController()
const platforms = [
  { name: 'ARM64', icon: 'i-simple-icons-apple' },
  { name: 'Intel', icon: 'i-simple-icons-apple' },
  { name: 'Windows', icon: 'i-simple-icons-windows' },
  { name: 'Linux', icon: 'i-simple-icons-linux' },
  { name: 'iOS', icon: 'i-simple-icons-apple' },
  { name: 'Android', icon: 'i-simple-icons-android' }
] as const
const state = ref<{ choice?: 'ARM64' | 'Intel', open?: boolean }>({})
const selected = computed<typeof platforms[number]>(() => platforms.find(item => item.name === (state.value.choice ?? client.state.platform)) ?? platforms[0])
const architecture = computed<'ARM64' | 'Intel' | undefined>(() => {
  const name = selected.value.name
  return name === 'ARM64' || name === 'Intel' ? name : undefined
})
const items = computed<DropdownMenuItem[]>(() => platforms.map(({ name, icon }) => {
  if (name !== 'ARM64' && name !== 'Intel') return { label: name, icon, disabled: true }
  return {
    label: `macOS · ${name}`,
    icon,
    active: architecture.value === name,
    to: client.download(name),
    external: true,
    class: 'cursor-pointer data-highlighted:before:bg-blue-100! data-highlighted:text-blue-800!',
    onSelect: () => { state.value.choice = name }
  }
}))

onMounted(() => {
  void client.detect()
  void client.load(controller.signal)
})
onBeforeUnmount(() => controller.abort())
</script>

<template>
  <div class="flex items-stretch border border-line bg-white text-sm font-medium tracking-tight sm:text-base">
    <a
      v-if="architecture"
      class="flex items-stretch transition-colors hover:bg-azure hover:text-white active:bg-blue-800"
      :href="client.download(architecture)"
      :aria-label="`${tt('Download client')} · macOS ${architecture}`"
    >
      <span class="flex items-center border-r border-line px-3 py-3 sm:px-5 sm:py-4">{{ tt('Download client') }}</span>
      <span class="flex items-center gap-2 pl-3 pr-1 sm:pl-4">
        <UIcon :name="selected.icon" class="size-5" />
        {{ selected.name }}
      </span>
    </a>
    <button v-else type="button" class="flex items-center transition-colors hover:bg-blue-50 hover:text-azure" @click="state.open = true">
      <span class="border-r border-line px-3 py-3 sm:px-5 sm:py-4">{{ tt('Download client') }}</span>
      <UIcon :name="selected.icon" class="mx-2 size-5" />
      {{ selected.name }}
    </button>
    <UDropdownMenu
      :open="!!state.open"
      :items="items"
      :external-icon="false"
      :content="{ align: 'end' }"
      :ui="{ content: 'w-60', item: 'gap-3 p-3', itemLeadingIcon: 'text-ink' }"
      @update:open="state.open = $event || undefined"
    >
      <button type="button" class="flex w-10 items-center justify-center transition-colors hover:bg-azure hover:text-white aria-expanded:bg-zinc-100 aria-expanded:text-ink" :aria-label="`${tt('Choose platform')} · ${selected.name}`">
        <UIcon name="i-lucide-chevron-down" class="size-4" />
      </button>
      <template #item-trailing="{ item }">
        <span v-if="item.disabled" class="ml-auto bg-zinc-200 px-1.5 py-0.5 text-xs text-ink">{{ tt('Soon') }}</span>
        <UIcon v-else-if="item.active" name="i-lucide-check" class="ml-auto size-4 text-azure" />
      </template>
    </UDropdownMenu>
  </div>
</template>
