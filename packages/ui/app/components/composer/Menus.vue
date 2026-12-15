<script setup lang="ts">
// Listboxes above the composer (Composer.dc.html "slash" and "mention"): arrows move, Enter picks, Esc closes.
import type { MenuOption } from '~/utils/composer'

defineProps<{ kind: 'slash' | 'mention', options: MenuOption[], active: number, empty?: string }>()
defineEmits<{ pick: [option: MenuOption], hover: [index: number] }>()
</script>

<template>
  <div
    role="listbox"
    :aria-label="kind === 'slash' ? tt('Commands') : tt('Mentions')"
    class="border border-accented bg-hover text-[12.5px]"
  >
    <div
      v-for="(o, i) in options"
      :key="o.key"
      role="option"
      :aria-selected="i === active"
      class="flex cursor-pointer items-center border-l-2 px-2.5 py-1.5"
      :class="[i === active ? 'border-accent bg-raised' : 'border-transparent', kind === 'slash' ? 'gap-3' : 'gap-2.5']"
      @mouseenter="$emit('hover', i)"
      @mousedown.prevent="$emit('pick', o)"
    >
      <template v-if="kind === 'slash'">
        <span class="w-[140px] shrink-0 text-strong">{{ o.label }}</span>
        <span class="min-w-0 flex-1 truncate text-muted">{{ o.detail }}</span>
        <span class="text-[11px] text-muted">{{ o.tag }}</span>
      </template>
      <template v-else>
        <UiIcon
          :name="o.icon ?? 'file'"
          :size="14"
          :class="o.iconCls"
        />
        <span class="text-strong">{{ o.label }}</span>
        <span class="truncate text-muted">{{ o.detail }}</span>
      </template>
    </div>
    <div
      v-if="kind === 'slash'"
      class="flex gap-3.5 border-t border-default px-2.5 py-[5px] text-[11px] text-muted"
    >
      <span class="inline-flex items-center gap-1"><UiKeys keys="arrowup arrowdown" />{{ tt('navigate') }}</span>
      <span class="inline-flex items-center gap-1"><UiKeys keys="enter" />{{ tt('select') }}</span>
      <span class="inline-flex items-center gap-1"><UiKeys keys="escape" />{{ tt('close') }}</span>
    </div>
    <div
      v-if="!options.length"
      class="px-2.5 py-1.5 text-muted"
    >
      {{ empty || tt('No matches') }}
    </div>
  </div>
</template>
