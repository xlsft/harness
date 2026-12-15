<script setup lang="ts">
type Picker = 'model' | 'mode' | 'effort'

defineProps<{
  name: Picker
  label: string
  value: string
  provider?: string
  disabled?: boolean
}>()
const menu = defineModel<Picker | ''>('menu', { required: true })
</script>

<template>
  <UPopover
    :open="menu === name"
    :content="{ side: 'top', align: 'end', sideOffset: 6 }"
    @update:open="menu = $event ? name : ''"
  >
    <button
      type="button"
      :aria-label="label"
      :disabled="disabled"
      class="flex shrink-0 items-center gap-1.5 px-2 py-1 text-[11.5px] whitespace-nowrap text-muted hover:bg-hover hover:text-toned disabled:opacity-50"
      :class="[menu === name && 'bg-hover', name === 'effort' && 'max-sm:hidden @max-[560px]:hidden']"
    >
      <span
        :class="name !== 'effort' && 'text-strong'"
        :title="provider"
      >{{ value }}</span>
    </button>
    <template #content>
      <div
        :role="name === 'effort' ? undefined : 'listbox'"
        :aria-label="name === 'effort' ? undefined : label"
        class="overflow-hidden border border-accented bg-hover"
        :class="name !== 'effort' && ['max-w-[calc(100vw-32px)] text-[12.5px]', name === 'model' ? 'w-[380px]' : 'w-[340px]']"
      >
        <slot />
      </div>
    </template>
  </UPopover>
</template>
