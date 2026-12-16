<script setup lang="ts">
import type { EffortLevel } from '~/utils/composer'

const props = defineProps<{
  label: string
  value: string
  levels: EffortLevel[]
  recommended?: string
  compact?: boolean
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ pick: [level: string] }>()
const selected = computed(() => props.levels.find(level => level.id === props.value)?.label ?? props.value)

function pick(id: string) {
  open.value = false
  emit('pick', id)
}
</script>

<template>
  <UiMenu
    v-model:open="open"
    side="top"
    :label="label"
  >
    <template #trigger>
      <button
        type="button"
        :aria-label="label"
        class="flex shrink-0 items-center gap-1 text-muted hover:bg-hover hover:text-strong aria-expanded:bg-hover max-sm:hidden"
        :class="compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-[11.5px] @max-[560px]:hidden'"
      >
        {{ selected }}
        <UiIcon
          v-if="compact"
          name="down"
          :size="11"
        />
      </button>
    </template>
    <UiMenuItem
      v-for="level in levels"
      :key="level.id"
      role="menuitemradio"
      reserve
      :checked="level.id === value"
      :value="level.id === recommended ? tt('Recommended') : ''"
      value-class="text-xs text-muted"
      @click="pick(level.id)"
    >
      {{ level.label }}
    </UiMenuItem>
  </UiMenu>
</template>
