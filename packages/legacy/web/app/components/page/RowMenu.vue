<script setup lang="ts">
import { useRowMenuAction } from '~/composables/navigation/useRowMenuAction'
import type { RowMenuItem } from '~/lib/menu'

const props = defineProps<{ items: (RowMenuItem | null)[], label: string, align?: 'start' | 'end' }>()
const open = ref<boolean>(false)
const run = useRowMenuAction(open, () => props.items)

// Separators only between visible items, never first or last.
const shown = computed(() => props.items.filter((it, i, all) => it || (i > 0 && all[i - 1] && all.slice(i + 1).some(Boolean))))
</script>

<template>
  <UiMenu
    v-model:open="open"
    :label="label"
    :align="align ?? 'start'"
  >
    <template
      v-if="$slots.default"
      #trigger
    >
      <slot :open="open" />
    </template>
    <template
      v-for="(it, i) in shown"
      :key="i"
    >
      <div
        v-if="!it"
        class="my-1 h-px bg-line-strong"
      />
      <UiMenuItem
        v-else
        :disabled="it.disabled"
        @click="run(it)"
      >
        {{ it.label }}
      </UiMenuItem>
    </template>
  </UiMenu>
</template>
