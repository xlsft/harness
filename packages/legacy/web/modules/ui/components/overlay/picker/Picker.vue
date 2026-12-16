<script setup lang="ts">
defineOptions({ inheritAttrs: false })
defineProps<{
  label: string
  value: string
  detail?: string
  disabled?: boolean
  compact?: boolean
  layout?: 'list' | 'wide' | 'custom'
}>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <UPopover
    v-model:open="open"
    :content="{ side: 'top', align: 'end', sideOffset: 6 }"
  >
    <button
      v-bind="$attrs"
      type="button"
      :aria-label="label"
      :disabled="disabled"
      class="flex shrink-0 items-center whitespace-nowrap text-muted hover:text-toned disabled:opacity-50"
      :class="compact
        ? ['gap-1 border px-1.5 py-0.5 text-[11px]', open ? 'border-accent' : 'border-transparent']
        : ['gap-1.5 px-2 py-1 text-[11.5px] hover:bg-hover', open && 'bg-hover']"
    >
      <span
        :class="layout !== 'custom' && 'text-strong'"
        :title="detail"
      >{{ value }}</span>
      <template v-if="compact">
        <span
          v-if="detail"
          class="max-sm:hidden"
        >· {{ detail }}</span>
        <UiIcon
          name="down"
          :size="11"
        />
      </template>
    </button>
    <template #content>
      <div
        :role="layout === 'custom' ? undefined : 'listbox'"
        :aria-label="layout === 'custom' ? undefined : label"
        class="overflow-hidden border border-accented bg-hover"
        :class="layout !== 'custom' && ['max-w-[calc(100vw-32px)] text-[12.5px]', layout === 'wide' ? 'w-[380px]' : 'w-[340px]']"
      >
        <slot />
      </div>
    </template>
  </UPopover>
</template>
